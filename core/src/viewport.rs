//! Which part of the endless page is on screen.
//!
//! A screen position is a page position times `scale`, plus an offset:
//! `screen = page * scale + offset`. Panning changes the offset; zooming
//! changes the scale while keeping the point under the fingers where it is.

/// The smallest and largest zoom. Below the minimum handwriting is a smudge;
/// above the maximum a single letter fills the screen.
pub const MIN_SCALE: f32 = 0.25;
pub const MAX_SCALE: f32 = 6.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    pub scale: f32,
    pub offset_x: f32,
    pub offset_y: f32,
}

impl Default for Viewport {
    fn default() -> Self {
        Self {
            scale: 1.0,
            offset_x: 0.0,
            offset_y: 0.0,
        }
    }
}

impl Viewport {
    /// Moves the page by a distance measured on screen.
    pub fn pan(&mut self, dx: f32, dy: f32) {
        self.offset_x += dx;
        self.offset_y += dy;
    }

    /// Zooms by `factor` around a screen position, so that whatever is under
    /// that position (two fingers, or the mouse) stays under it. The zoom
    /// stops at the limits instead of going past them.
    pub fn zoom_at(&mut self, screen_x: f32, screen_y: f32, factor: f32) {
        let scale = (self.scale * factor).clamp(MIN_SCALE, MAX_SCALE);
        let applied = scale / self.scale;
        self.offset_x = screen_x - (screen_x - self.offset_x) * applied;
        self.offset_y = screen_y - (screen_y - self.offset_y) * applied;
        self.scale = scale;
    }

    pub fn to_page(self, screen_x: f32, screen_y: f32) -> (f32, f32) {
        (
            (screen_x - self.offset_x) / self.scale,
            (screen_y - self.offset_y) / self.scale,
        )
    }

    pub fn to_screen(self, page_x: f32, page_y: f32) -> (f32, f32) {
        (
            page_x * self.scale + self.offset_x,
            page_y * self.scale + self.offset_y,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: (f32, f32), b: (f32, f32)) -> bool {
        (a.0 - b.0).abs() < 1e-3 && (a.1 - b.1).abs() < 1e-3
    }

    #[test]
    fn starts_with_the_page_origin_at_the_screen_origin() {
        let view = Viewport::default();
        assert_eq!(view.to_page(30.0, 40.0), (30.0, 40.0));
        assert_eq!(view.to_screen(30.0, 40.0), (30.0, 40.0));
    }

    #[test]
    fn panning_moves_what_is_under_a_screen_position() {
        let mut view = Viewport::default();
        view.pan(-100.0, 50.0);
        assert_eq!(view.to_page(0.0, 0.0), (100.0, -50.0));
    }

    #[test]
    fn zooming_keeps_the_point_under_the_fingers_in_place() {
        let mut view = Viewport::default();
        view.pan(20.0, 10.0);
        let under_fingers = view.to_page(300.0, 200.0);
        view.zoom_at(300.0, 200.0, 2.0);
        assert_eq!(view.scale, 2.0);
        assert!(close(view.to_page(300.0, 200.0), under_fingers));
        assert!(close(
            view.to_screen(under_fingers.0, under_fingers.1),
            (300.0, 200.0)
        ));
    }

    #[test]
    fn zooming_stops_at_the_limits_without_drifting() {
        let mut view = Viewport::default();
        let under_fingers = view.to_page(100.0, 100.0);
        for _ in 0..20 {
            view.zoom_at(100.0, 100.0, 2.0);
        }
        assert_eq!(view.scale, MAX_SCALE);
        assert!(close(view.to_page(100.0, 100.0), under_fingers));
        for _ in 0..20 {
            view.zoom_at(100.0, 100.0, 0.5);
        }
        assert_eq!(view.scale, MIN_SCALE);
        assert!(close(view.to_page(100.0, 100.0), under_fingers));
    }

    #[test]
    fn page_and_screen_positions_convert_back_and_forth() {
        let mut view = Viewport::default();
        view.pan(-37.0, 12.5);
        view.zoom_at(50.0, 60.0, 1.7);
        let page = view.to_page(123.0, 456.0);
        assert!(close(view.to_screen(page.0, page.1), (123.0, 456.0)));
    }
}
