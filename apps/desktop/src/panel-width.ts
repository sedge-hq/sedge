/** The narrowest and widest a side panel goes, in points at 100 %. */
export const PANEL_MIN = 280;
export const PANEL_MAX = 720;

/**
 * The width a side panel's left edge was dragged to: dragging left (a negative `dx`) widens it.
 * `dx` is in points on screen; `scale` is the zoom, since widths are kept at 100 %.
 */
export const panelWidth = (start: number, dx: number, scale: number) =>
    Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, start - dx / scale)));
