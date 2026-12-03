// sedge's helper on macOS: a small app without a window or Dock icon, for the two things macOS lets
// only apps do. sedge runs `sedge-helper <command>`:
//
//   show          posts a notification, with this app's icon on it. The text is in the environment:
//                 SEDGE_NOTICE_ID, SEDGE_NOTICE_TITLE and SEDGE_NOTICE_BODY.
//   ask           has macOS ask the user whether sedge may show notifications, and waits for the
//                 answer: the question goes away with this process.
//   load <plist>  has launchd load a job. Started with `open`, this is an app of its own to macOS, so
//                 the job isn't the desktop app's, and doesn't keep its Dock icon after it quits.
//
// Without a command macOS started it, because a notification was pressed: it opens the desktop app
// when there is one. The exit codes are what packages/daemon/src/system-notify.ts goes by.
//
// The desktop app has a copy of the program beside its own (Contents/MacOS), signed with the app's
// identifier: notifications from that one are the app's, with its permission.
#import <AppKit/AppKit.h>
#import <UserNotifications/UserNotifications.h>

enum {
    DONE = 0,
    FAILED = 1,
    /** The user turned sedge's notifications off. */
    OFF = 3,
    /** The user was never asked. */
    UNASKED = 4,
};

static NSString *const DESKTOP = @"sh.sedge.desktop";
/** Set while macOS's question has no answer, and for good when it never gets one. */
static NSString *const OPEN_QUESTION = @"SedgeOpenQuestion";

static void fail(NSString *why) {
    fprintf(stderr, "%s\n", why.UTF8String ?: "it failed");
    exit(FAILED);
}

static void off(void) {
    fprintf(stderr, "they're turned off for Sedge in System Settings, Notifications\n");
    exit(OFF);
}

static NSString *given(NSString *name) {
    return NSProcessInfo.processInfo.environment[name] ?: @"";
}

static void show(UNUserNotificationCenter *center) {
    [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
        if (settings.authorizationStatus == UNAuthorizationStatusDenied) {
            // macOS says so from the moment it asks: only an answer is a no.
            if ([NSUserDefaults.standardUserDefaults boolForKey:OPEN_QUESTION])
                fail(@"macOS's question about them wasn't answered");
            off();
        }
        if (settings.authorizationStatus == UNAuthorizationStatusNotDetermined) exit(UNASKED);
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.title = given(@"SEDGE_NOTICE_TITLE");
        content.body = given(@"SEDGE_NOTICE_BODY");
        NSString *identifier = given(@"SEDGE_NOTICE_ID");
        if (!identifier.length) identifier = NSUUID.UUID.UUIDString;
        [center addNotificationRequest:[UNNotificationRequest requestWithIdentifier:identifier
                                                                            content:content
                                                                            trigger:nil]
                 withCompletionHandler:^(NSError *error) {
                     if (error) fail(error.localizedDescription);
                     exit(DONE);
                 }];
    }];
}

static void ask(UNUserNotificationCenter *center) {
    // Not ended with the sedge that asked: a question that goes unanswered is never put again.
    setsid();
    [NSUserDefaults.standardUserDefaults setBool:YES forKey:OPEN_QUESTION];
    [NSUserDefaults.standardUserDefaults synchronize];
    // What the desktop app asks for too: whichever asks first, asks for both.
    [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound |
                                            UNAuthorizationOptionBadge
                          completionHandler:^(BOOL granted, NSError *error) {
                              if (error) fail(error.localizedDescription);
                              [NSUserDefaults.standardUserDefaults
                                  removeObjectForKey:OPEN_QUESTION];
                              [NSUserDefaults.standardUserDefaults synchronize];
                              if (granted) exit(DONE);
                              off();
                          }];
}

static void load(NSString *plist) {
    NSString *domain = [NSString stringWithFormat:@"gui/%d", getuid()];
    execl("/bin/launchctl", "launchctl", "bootstrap", domain.UTF8String,
          plist.fileSystemRepresentation, NULL);
    fail(@"launchctl didn't start");
}

@interface Pressed : NSObject <NSApplicationDelegate, UNUserNotificationCenterDelegate>
@end

@implementation Pressed
- (void)applicationWillFinishLaunching:(NSNotification *)__unused notification {
    UNUserNotificationCenter.currentNotificationCenter.delegate = self;
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)__unused center
    didReceiveNotificationResponse:(UNNotificationResponse *)__unused response
             withCompletionHandler:(void (^)(void))done {
    done();
    NSURL *app = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:DESKTOP];
    if (!app) exit(DONE);
    [NSWorkspace.sharedWorkspace
        openApplicationAtURL:app
               configuration:[NSWorkspaceOpenConfiguration configuration]
           completionHandler:^(NSRunningApplication *__unused opened, NSError *error) {
               if (error) fail(error.localizedDescription);
               exit(DONE);
           }];
}
@end

int main(void) {
    @autoreleasepool {
        NSArray<NSString *> *args = NSProcessInfo.processInfo.arguments;
        NSString *command = args.count > 1 ? args[1] : nil;
        if ([command isEqualToString:@"load"] && args.count == 3) load(args[2]);
        if ([command isEqualToString:@"show"] || [command isEqualToString:@"ask"]) {
            // macOS takes notifications only from apps it knows, and nobody opened this one.
            LSRegisterURL((__bridge CFURLRef)NSBundle.mainBundle.bundleURL, false);
            UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
            if ([command isEqualToString:@"show"]) show(center);
            else ask(center);
            dispatch_main();
        }
        NSApplication *app = NSApplication.sharedApplication;
        Pressed *pressed = [Pressed new];
        app.delegate = pressed;
        // Opened by hand, nothing was pressed: it doesn't stay.
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC),
                       dispatch_get_main_queue(), ^{ exit(DONE); });
        [app run];
    }
    return 0;
}
