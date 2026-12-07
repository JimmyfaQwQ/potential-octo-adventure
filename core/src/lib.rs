//! Ink core.
//!
//! The logic lives in plain Rust modules (`model`, `geometry`, `page`,
//! `viewport`, `format`) that are tested natively with `cargo test`. This
//! file is the thin layer JavaScript sees. Only numbers and arrays of numbers
//! cross the boundary:
//!
//! - a position is two numbers, in page units unless a name says "screen";
//! - a run of pen samples is a flat array of x, y, pressure triples;
//! - a lasso is a flat array of x, y pairs;
//! - a saved page is bytes.
//!
//! What stays in TypeScript (docs/engineering.md): collecting pointer events,
//! drawing to the canvas from the samples this crate returns, typed text, and
//! everything that floats above the paper.

mod format;
mod geometry;
mod lines;
mod model;
mod page;
mod viewport;

use model::{Point, Rect};
use page::{Page, Undone};
use viewport::Viewport;
use wasm_bindgen::prelude::*;

/// Returns the stored-page format version this build writes.
#[wasm_bindgen(js_name = formatVersion)]
pub fn format_version() -> u32 {
    format::FORMAT_VERSION as u32
}

fn to_points(samples: &[f32]) -> Vec<Point> {
    // Whole triples only: a trailing partial sample is dropped.
    samples
        .as_chunks::<3>()
        .0
        .iter()
        .map(|&[x, y, pressure]| Point::new(x, y, pressure))
        .collect()
}

fn to_samples(points: &[Point]) -> Vec<f32> {
    points
        .iter()
        .flat_map(|point| [point.x, point.y, point.pressure])
        .collect()
}

/// A page of ink.
#[wasm_bindgen]
pub struct InkPage {
    page: Page,
}

impl Default for InkPage {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl InkPage {
    /// An empty page.
    #[wasm_bindgen(constructor)]
    pub fn new() -> InkPage {
        InkPage { page: Page::new() }
    }

    /// Opens a saved page. Throws if the bytes are not a page this build can read.
    #[wasm_bindgen(js_name = fromBytes)]
    pub fn from_bytes(bytes: &[u8]) -> Result<InkPage, JsError> {
        Page::from_bytes(bytes)
            .map(|page| InkPage { page })
            .map_err(|error| JsError::new(&error.to_string()))
    }

    /// The page as bytes to store.
    #[wasm_bindgen(js_name = toBytes)]
    pub fn to_bytes(&self) -> Vec<u8> {
        self.page.to_bytes()
    }

    #[wasm_bindgen(js_name = isEmpty)]
    pub fn is_empty(&self) -> bool {
        self.page.is_empty()
    }

    /// The ids of the strokes, in drawing order.
    #[wasm_bindgen(js_name = strokeIds)]
    pub fn stroke_ids(&self) -> Vec<u32> {
        self.page.strokes().iter().map(|stroke| stroke.id).collect()
    }

    /// A stroke's samples as x, y, pressure triples; empty if there is no such stroke.
    #[wasm_bindgen(js_name = strokeSamples)]
    pub fn stroke_samples(&self, id: u32) -> Vec<f32> {
        self.page
            .stroke(id)
            .map(|stroke| to_samples(&stroke.points))
            .unwrap_or_default()
    }

    /// The rectangle around all the ink as [minX, minY, maxX, maxY]; empty for an empty page.
    pub fn bounds(&self) -> Vec<f32> {
        match self.page.bounds() {
            Some(rect) => vec![rect.min_x, rect.min_y, rect.max_x, rect.max_y],
            None => Vec::new(),
        }
    }

    // --- Lines ---

    /// The rectangle around each line, as [minX, minY, maxX, maxY] per line,
    /// in reading order: line number N is the Nth rectangle.
    ///
    /// `typed` holds one rectangle (four numbers) for each line of typed
    /// text, which lives outside the core, so that typing and ink are grouped
    /// together.
    #[wasm_bindgen(js_name = lineRects)]
    pub fn line_rects(&self, typed: &[f32]) -> Vec<f32> {
        self.group(typed)
            .rects
            .iter()
            .flat_map(|rect| [rect.min_x, rect.min_y, rect.max_x, rect.max_y])
            .collect()
    }

    /// The line number (1 or more) of each stroke, in the order of
    /// `strokeIds`, followed by the line number of each typed rectangle.
    #[wasm_bindgen(js_name = lineNumbers)]
    pub fn line_numbers(&self, typed: &[f32]) -> Vec<u32> {
        self.group(typed).line_of
    }

    // --- The pen ---

    #[wasm_bindgen(js_name = beginStroke)]
    pub fn begin_stroke(&mut self, x: f32, y: f32, pressure: f32) {
        self.page.begin_stroke(Point::new(x, y, pressure));
    }

    /// Adds samples (x, y, pressure triples) to the stroke being drawn.
    #[wasm_bindgen(js_name = extendStroke)]
    pub fn extend_stroke(&mut self, samples: &[f32]) {
        self.page.extend_stroke(&to_points(samples));
    }

    /// The samples of the stroke being drawn, to show it while the pen moves.
    #[wasm_bindgen(js_name = drawingSamples)]
    pub fn drawing_samples(&self) -> Vec<f32> {
        to_samples(self.page.drawing())
    }

    /// Finishes the stroke and returns its id, or 0 if the pen was not down.
    #[wasm_bindgen(js_name = endStroke)]
    pub fn end_stroke(&mut self) -> u32 {
        self.page.end_stroke().unwrap_or(0)
    }

    #[wasm_bindgen(js_name = cancelStroke)]
    pub fn cancel_stroke(&mut self) {
        self.page.cancel_stroke();
    }

    // --- Finding strokes ---

    /// The id of the topmost stroke within `radius` of a position, or 0.
    #[wasm_bindgen(js_name = strokeAt)]
    pub fn stroke_at(&self, x: f32, y: f32, radius: f32) -> u32 {
        self.page.stroke_at(x, y, radius).unwrap_or(0)
    }

    /// The ids of the strokes mostly inside a lasso (x, y pairs).
    #[wasm_bindgen(js_name = strokesInLasso)]
    pub fn strokes_in_lasso(&self, corners: &[f32]) -> Vec<u32> {
        self.page.strokes_in_lasso(corners)
    }

    // --- The eraser ---

    #[wasm_bindgen(js_name = beginErase)]
    pub fn begin_erase(&mut self) {
        self.page.begin_erase();
    }

    /// Removes every stroke within `radius` of a position. Returns how many went.
    #[wasm_bindgen(js_name = eraseAt)]
    pub fn erase_at(&mut self, x: f32, y: f32, radius: f32) -> u32 {
        self.page.erase_at(x, y, radius) as u32
    }

    #[wasm_bindgen(js_name = endErase)]
    pub fn end_erase(&mut self) {
        self.page.end_erase();
    }

    // --- A selection ---

    /// Moves strokes by a distance in page units. Returns whether anything moved.
    #[wasm_bindgen(js_name = moveStrokes)]
    pub fn move_strokes(&mut self, ids: &[u32], dx: f32, dy: f32) -> bool {
        self.page.move_strokes(ids, dx, dy)
    }

    /// Removes strokes. Returns how many went.
    #[wasm_bindgen(js_name = deleteStrokes)]
    pub fn delete_strokes(&mut self, ids: &[u32]) -> u32 {
        self.page.delete_strokes(ids) as u32
    }

    // --- Undo ---

    /// Notes a change made outside the core (typed text), so that Undo
    /// reaches it in order. `token` must be 1 or more.
    #[wasm_bindgen(js_name = recordExternal)]
    pub fn record_external(&mut self, token: u32) {
        self.page.record_external(token);
    }

    #[wasm_bindgen(js_name = canUndo)]
    pub fn can_undo(&self) -> bool {
        self.page.can_undo()
    }

    /// Takes back the last thing done. Returns -1 if there was nothing to
    /// undo, 0 if ink changed, or the token of an outside change (1 or more)
    /// that its owner must now reverse.
    pub fn undo(&mut self) -> i32 {
        match self.page.undo() {
            Undone::Nothing => -1,
            Undone::Ink => 0,
            Undone::External(token) => token as i32,
        }
    }
}

impl InkPage {
    fn group(&self, typed: &[f32]) -> lines::Lines {
        let mut rects: Vec<Rect> = self.page.strokes().iter().map(|stroke| stroke.bounds()).collect();
        rects.extend(
            typed
                .as_chunks::<4>()
                .0
                .iter()
                .map(|&[min_x, min_y, max_x, max_y]| Rect {
                    min_x,
                    min_y,
                    max_x,
                    max_y,
                }),
        );
        lines::group_into_lines(&rects)
    }
}

/// Which part of the endless page is on screen.
#[wasm_bindgen]
pub struct InkViewport {
    view: Viewport,
}

impl Default for InkViewport {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl InkViewport {
    #[wasm_bindgen(constructor)]
    pub fn new() -> InkViewport {
        InkViewport {
            view: Viewport::default(),
        }
    }

    #[wasm_bindgen(getter)]
    pub fn scale(&self) -> f32 {
        self.view.scale
    }

    #[wasm_bindgen(getter, js_name = offsetX)]
    pub fn offset_x(&self) -> f32 {
        self.view.offset_x
    }

    #[wasm_bindgen(getter, js_name = offsetY)]
    pub fn offset_y(&self) -> f32 {
        self.view.offset_y
    }

    /// Moves the page by a distance measured on screen.
    pub fn pan(&mut self, dx: f32, dy: f32) {
        self.view.pan(dx, dy);
    }

    /// Zooms by `factor` around a screen position, keeping what is under it in place.
    #[wasm_bindgen(js_name = zoomAt)]
    pub fn zoom_at(&mut self, screen_x: f32, screen_y: f32, factor: f32) {
        self.view.zoom_at(screen_x, screen_y, factor);
    }

    /// A screen position as a page position, [x, y].
    #[wasm_bindgen(js_name = toPage)]
    pub fn to_page(&self, screen_x: f32, screen_y: f32) -> Vec<f32> {
        let (x, y) = self.view.to_page(screen_x, screen_y);
        vec![x, y]
    }

    /// A page position as a screen position, [x, y].
    #[wasm_bindgen(js_name = toScreen)]
    pub fn to_screen(&self, page_x: f32, page_y: f32) -> Vec<f32> {
        let (x, y) = self.view.to_screen(page_x, page_y);
        vec![x, y]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_the_format_version() {
        assert_eq!(format_version(), 1);
    }

    #[test]
    fn samples_cross_the_boundary_as_triples_and_back() {
        let points = to_points(&[1.0, 2.0, 0.5, 3.0, 4.0, 0.9]);
        assert_eq!(points, vec![Point::new(1.0, 2.0, 0.5), Point::new(3.0, 4.0, 0.9)]);
        assert_eq!(to_samples(&points), vec![1.0, 2.0, 0.5, 3.0, 4.0, 0.9]);
        // A trailing partial sample is ignored, not misread.
        assert_eq!(to_points(&[1.0, 2.0, 0.5, 9.0]).len(), 1);
    }

    #[test]
    fn the_wrapper_reports_no_stroke_as_zero_and_nothing_to_undo_as_minus_one() {
        let mut page = InkPage::new();
        assert_eq!(page.end_stroke(), 0);
        assert_eq!(page.stroke_at(0.0, 0.0, 5.0), 0);
        assert_eq!(page.undo(), -1);
        page.begin_stroke(0.0, 0.0, 0.5);
        page.extend_stroke(&[10.0, 0.0, 0.5]);
        let id = page.end_stroke();
        assert!(id >= 1);
        assert_eq!(page.stroke_ids(), vec![id]);
        page.record_external(4);
        assert_eq!(page.undo(), 4);
        assert_eq!(page.undo(), 0);
        assert!(page.is_empty());
    }
}
