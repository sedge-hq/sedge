// Prints the window id of the dev app's main window: a window titled "Sedge" whose owner's name
// contains argv[1] (the development host's), on any space; with argv[2], only that process's (other
// dev builds may be open). The host can leave a second 1200-point launch window in the list.
// The screenshot build uses a fixed width of 1280 points, even on a Retina display. `screencapture -l <id>` captures just it.
import CoreGraphics
import Foundation

let owner = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : ""
let pid = CommandLine.arguments.count > 2 ? Int(CommandLine.arguments[2]) : nil
let list = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list {
    let name = w[kCGWindowOwnerName as String] as? String ?? ""
    let title = w[kCGWindowName as String] as? String ?? ""
    let layer = w[kCGWindowLayer as String] as? Int ?? 1
    let bounds = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
    let width = bounds["Width"] as? Double ?? 0
    let ownerPid = w[kCGWindowOwnerPID as String] as? Int
    if pid != nil && ownerPid != pid { continue }
    if !owner.isEmpty && name.contains(owner) && title == "Sedge" && layer == 0 && width == 1280 {
        print(w[kCGWindowNumber as String] as? Int ?? 0)
        exit(0)
    }
}
exit(1)
