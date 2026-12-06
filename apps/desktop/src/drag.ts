import { PanResponder } from 'nsh';

/**
 * A drag's handlers: it keeps the drag once it has it (a step or a tile moving, a wire being drawn,
 * a corner resizing), so what's around it can't take it over mid-way (PanResponder's move and
 * termination rules). A mouse drag reaches only PanResponders in NSH, not mouse-move handlers.
 */
export const holding = (handlers: {
    grant: () => void;
    move: (dx: number, dy: number) => void;
    release?: (dx: number, dy: number) => void;
}) =>
    PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => false,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => handlers.grant(),
        onPanResponderMove: (_, g) => handlers.move(g.dx, g.dy),
        onPanResponderRelease: (_, g) => handlers.release?.(g.dx, g.dy),
        onPanResponderTerminate: (_, g) => handlers.release?.(g.dx, g.dy),
    });
