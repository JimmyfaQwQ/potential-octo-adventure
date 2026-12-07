//! A page of ink and everything the tools do to it: the pen adds a stroke,
//! the eraser removes strokes, the lasso picks strokes to move or delete, and
//! Undo takes back the last thing done.

use crate::format::{self, FormatError, SavedPage};
use crate::geometry::{distance_squared_to_polyline, is_inside_polygon, simplify};
use crate::model::{Point, Rect, Stroke};

/// How far a sample may sit from the line through its neighbours before it is
/// kept, in page units. A quarter of a pixel cannot be seen at normal zoom.
const SIMPLIFY_TOLERANCE: f32 = 0.25;

/// How many steps Undo can go back. Old steps fall off the far end.
const HISTORY_LIMIT: usize = 300;

/// One thing that Undo can take back.
#[derive(Clone, Debug, PartialEq)]
enum Change {
    /// A stroke was drawn.
    Added(u32),
    /// Strokes were removed by the eraser or by deleting a selection, listed
    /// in the order they went. Each is kept with the place it had in the
    /// drawing order at the moment it was taken out.
    Removed(Vec<(usize, Stroke)>),
    /// Strokes were moved by this much.
    Moved { ids: Vec<u32>, dx: f32, dy: f32 },
    /// Something outside the core changed, such as typed text. The core only
    /// keeps its place in the order of things; whoever recorded it gets the
    /// number back from `undo` and reverses the change themselves. This is
    /// what lets the one Undo button cover ink and typing together.
    External(u32),
}

/// What `undo` took back.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Undone {
    /// There was nothing to undo.
    Nothing,
    /// Strokes changed; the page needs redrawing.
    Ink,
    /// An outside change with this number is to be reversed by its owner.
    External(u32),
}

#[derive(Debug, Default)]
pub struct Page {
    /// In drawing order: later strokes are drawn on top.
    strokes: Vec<Stroke>,
    next_id: u32,
    history: Vec<Change>,
    /// The stroke being drawn right now, if the pen is down.
    drawing: Option<Vec<Point>>,
    /// Strokes removed since the eraser touched down, if it is down. One drag
    /// of the eraser is one step for Undo, however many strokes it crosses.
    erasing: Option<Vec<(usize, Stroke)>>,
}

impl Page {
    pub fn new() -> Self {
        Self {
            next_id: 1,
            ..Self::default()
        }
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, FormatError> {
        let saved = format::decode(bytes)?;
        Ok(Self {
            strokes: saved.strokes,
            next_id: saved.next_id.max(1),
            ..Self::default()
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        format::encode(&SavedPage {
            next_id: self.next_id,
            strokes: self.strokes.clone(),
        })
    }

    pub fn strokes(&self) -> &[Stroke] {
        &self.strokes
    }

    pub fn stroke(&self, id: u32) -> Option<&Stroke> {
        self.strokes.iter().find(|stroke| stroke.id == id)
    }

    pub fn is_empty(&self) -> bool {
        self.strokes.is_empty()
    }

    /// The rectangle around all the ink, or None for an empty page.
    pub fn bounds(&self) -> Option<Rect> {
        self.strokes.iter().map(Stroke::bounds).reduce(Rect::union)
    }

    fn record(&mut self, change: Change) {
        self.history.push(change);
        if self.history.len() > HISTORY_LIMIT {
            self.history.remove(0);
        }
    }

    // --- The pen ---

    /// The pen touches the page.
    pub fn begin_stroke(&mut self, point: Point) {
        self.drawing = Some(vec![point]);
    }

    /// The pen moves. Ignored if the pen is not down.
    pub fn extend_stroke(&mut self, points: &[Point]) {
        if let Some(drawing) = &mut self.drawing {
            drawing.extend_from_slice(points);
        }
    }

    /// The samples of the stroke being drawn, to show it while the pen moves.
    pub fn drawing(&self) -> &[Point] {
        self.drawing.as_deref().unwrap_or(&[])
    }

    /// The pen lifts. The stroke is thinned out and joins the page; its id is
    /// returned, or None if the pen was not down.
    pub fn end_stroke(&mut self) -> Option<u32> {
        let points = self.drawing.take()?;
        let id = self.next_id;
        self.next_id += 1;
        self.strokes.push(Stroke {
            id,
            points: simplify(&points, SIMPLIFY_TOLERANCE),
        });
        self.record(Change::Added(id));
        Some(id)
    }

    /// The pen was interrupted, for example by a second finger starting a
    /// zoom. The unfinished stroke is dropped and nothing is recorded.
    pub fn cancel_stroke(&mut self) {
        self.drawing = None;
    }

    // --- Finding strokes ---

    /// The topmost stroke within `radius` of a position, if any.
    pub fn stroke_at(&self, x: f32, y: f32, radius: f32) -> Option<u32> {
        let radius_squared = radius * radius;
        self.strokes
            .iter()
            .rev()
            .find(|stroke| {
                stroke.bounds().is_near(x, y, radius)
                    && distance_squared_to_polyline(x, y, &stroke.points) <= radius_squared
            })
            .map(|stroke| stroke.id)
    }

    /// The strokes a lasso picks, in drawing order. `corners` is the lasso's
    /// outline as x, y pairs. A stroke is picked when at least half of its
    /// samples are inside, so a loop drawn roughly around a line of working
    /// takes that line and leaves the lines it merely clips.
    pub fn strokes_in_lasso(&self, corners: &[f32]) -> Vec<u32> {
        self.strokes
            .iter()
            .filter(|stroke| {
                let inside = stroke
                    .points
                    .iter()
                    .filter(|point| is_inside_polygon(point.x, point.y, corners))
                    .count();
                inside * 2 >= stroke.points.len()
            })
            .map(|stroke| stroke.id)
            .collect()
    }

    // --- The eraser ---

    /// The eraser touches the page.
    pub fn begin_erase(&mut self) {
        self.erasing = Some(Vec::new());
    }

    /// The eraser is at this position. Every stroke within `radius` is
    /// removed whole. Returns how many went. Ignored if the eraser is not
    /// down.
    pub fn erase_at(&mut self, x: f32, y: f32, radius: f32) -> usize {
        let Some(mut removed) = self.erasing.take() else {
            return 0;
        };
        let radius_squared = radius * radius;
        let before = removed.len();
        // From the top down, so that the places recorded stay valid as
        // strokes are taken out.
        for index in (0..self.strokes.len()).rev() {
            let stroke = &self.strokes[index];
            if stroke.bounds().is_near(x, y, radius)
                && distance_squared_to_polyline(x, y, &stroke.points) <= radius_squared
            {
                removed.push((index, self.strokes.remove(index)));
            }
        }
        let count = removed.len() - before;
        self.erasing = Some(removed);
        count
    }

    /// The eraser lifts. Everything it removed becomes one step for Undo.
    pub fn end_erase(&mut self) {
        if let Some(removed) = self.erasing.take()
            && !removed.is_empty()
        {
            self.record(Change::Removed(removed));
        }
    }

    // --- A selection ---

    /// Moves strokes by a distance in page units. Ids that are not on the
    /// page are ignored. Returns whether anything moved.
    pub fn move_strokes(&mut self, ids: &[u32], dx: f32, dy: f32) -> bool {
        let moved = self.shift(ids, dx, dy);
        if moved.is_empty() || (dx == 0.0 && dy == 0.0) {
            return false;
        }
        self.record(Change::Moved { ids: moved, dx, dy });
        true
    }

    fn shift(&mut self, ids: &[u32], dx: f32, dy: f32) -> Vec<u32> {
        let mut moved = Vec::new();
        for stroke in self.strokes.iter_mut().filter(|stroke| ids.contains(&stroke.id)) {
            for point in &mut stroke.points {
                point.x += dx;
                point.y += dy;
            }
            moved.push(stroke.id);
        }
        moved
    }

    /// Removes strokes. Returns how many went.
    pub fn delete_strokes(&mut self, ids: &[u32]) -> usize {
        let mut removed = Vec::new();
        for index in (0..self.strokes.len()).rev() {
            if ids.contains(&self.strokes[index].id) {
                removed.push((index, self.strokes.remove(index)));
            }
        }
        let count = removed.len();
        if count > 0 {
            self.record(Change::Removed(removed));
        }
        count
    }

    // --- Undo ---

    /// Notes that something outside the core changed, so that Undo reaches it
    /// in the right order. See `Change::External`.
    pub fn record_external(&mut self, token: u32) {
        self.record(Change::External(token));
    }

    pub fn can_undo(&self) -> bool {
        !self.history.is_empty()
    }

    /// Takes back the last thing done.
    pub fn undo(&mut self) -> Undone {
        // An unfinished stroke or erase is not in the history yet.
        self.drawing = None;
        self.end_erase();

        match self.history.pop() {
            None => Undone::Nothing,
            Some(Change::External(token)) => Undone::External(token),
            Some(Change::Added(id)) => {
                self.strokes.retain(|stroke| stroke.id != id);
                Undone::Ink
            }
            Some(Change::Removed(removed)) => {
                // Each place was recorded as the stroke left, so the list is
                // replayed backwards: the last one out goes back in first,
                // and every stroke lands where it was.
                for (index, stroke) in removed.into_iter().rev() {
                    let index = index.min(self.strokes.len());
                    self.strokes.insert(index, stroke);
                }
                Undone::Ink
            }
            Some(Change::Moved { ids, dx, dy }) => {
                self.shift(&ids, -dx, -dy);
                Undone::Ink
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(x: f32, y: f32) -> Point {
        Point::new(x, y, 0.5)
    }

    /// Draws a straight stroke from one point to another and returns its id.
    fn draw(page: &mut Page, from: (f32, f32), to: (f32, f32)) -> u32 {
        page.begin_stroke(p(from.0, from.1));
        page.extend_stroke(&[p((from.0 + to.0) / 2.0, (from.1 + to.1) / 2.0), p(to.0, to.1)]);
        page.end_stroke().expect("the pen was down")
    }

    fn ids(page: &Page) -> Vec<u32> {
        page.strokes().iter().map(|stroke| stroke.id).collect()
    }

    #[test]
    fn the_pen_adds_a_stroke_and_thins_out_its_samples() {
        let mut page = Page::new();
        assert!(page.is_empty());
        let id = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        // The middle sample was on the line between the ends.
        assert_eq!(page.stroke(id).unwrap().points, vec![p(0.0, 0.0), p(10.0, 0.0)]);
        assert_eq!(
            page.bounds(),
            Some(Rect {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 10.0,
                max_y: 0.0
            })
        );
    }

    #[test]
    fn a_tap_is_a_stroke_of_one_point() {
        let mut page = Page::new();
        page.begin_stroke(p(5.0, 5.0));
        let id = page.end_stroke().unwrap();
        assert_eq!(page.stroke(id).unwrap().points, vec![p(5.0, 5.0)]);
        assert_eq!(page.stroke_at(6.0, 5.0, 2.0), Some(id));
    }

    #[test]
    fn stroke_ids_are_never_reused() {
        let mut page = Page::new();
        let first = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        page.undo();
        let second = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        assert_ne!(first, second);
    }

    #[test]
    fn lifting_a_pen_that_was_not_down_does_nothing() {
        let mut page = Page::new();
        page.extend_stroke(&[p(1.0, 1.0)]);
        assert_eq!(page.end_stroke(), None);
        assert!(page.is_empty());
        assert!(!page.can_undo());
    }

    #[test]
    fn a_cancelled_stroke_leaves_no_trace() {
        let mut page = Page::new();
        page.begin_stroke(p(0.0, 0.0));
        page.extend_stroke(&[p(5.0, 5.0)]);
        assert_eq!(page.drawing().len(), 2);
        page.cancel_stroke();
        assert!(page.drawing().is_empty());
        assert_eq!(page.end_stroke(), None);
        assert!(!page.can_undo());
    }

    #[test]
    fn a_position_finds_the_topmost_stroke_near_it() {
        let mut page = Page::new();
        let lower = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        let upper = draw(&mut page, (5.0, -5.0), (5.0, 5.0));
        assert_eq!(page.stroke_at(5.0, 0.0, 1.0), Some(upper)); // where they cross
        assert_eq!(page.stroke_at(1.0, 0.5, 1.0), Some(lower));
        assert_eq!(page.stroke_at(1.0, 3.0, 1.0), None);
    }

    #[test]
    fn the_eraser_removes_whole_strokes_and_one_drag_is_one_undo() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        let b = draw(&mut page, (0.0, 10.0), (10.0, 10.0));
        let c = draw(&mut page, (0.0, 20.0), (10.0, 20.0));

        page.begin_erase();
        assert_eq!(page.erase_at(5.0, 0.5, 2.0), 1);
        assert_eq!(page.erase_at(5.0, 5.0, 2.0), 0); // between the lines
        assert_eq!(page.erase_at(5.0, 19.0, 2.0), 1);
        page.end_erase();
        assert_eq!(ids(&page), vec![b]);

        assert_eq!(page.undo(), Undone::Ink);
        assert_eq!(ids(&page), vec![a, b, c]); // back, and in their old order
    }

    #[test]
    fn an_eraser_drag_that_touches_nothing_is_not_an_undo_step() {
        let mut page = Page::new();
        draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        page.begin_erase();
        page.erase_at(50.0, 50.0, 2.0);
        page.end_erase();
        // The only step is the stroke itself.
        assert_eq!(page.undo(), Undone::Ink);
        assert!(page.is_empty());
        assert_eq!(page.undo(), Undone::Nothing);
    }

    #[test]
    fn the_eraser_does_nothing_unless_it_is_down() {
        let mut page = Page::new();
        draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        assert_eq!(page.erase_at(5.0, 0.0, 2.0), 0);
        assert_eq!(page.strokes().len(), 1);
    }

    #[test]
    fn a_lasso_picks_strokes_that_are_mostly_inside_it() {
        let mut page = Page::new();
        let inside = draw(&mut page, (2.0, 2.0), (8.0, 2.0));
        let outside = draw(&mut page, (20.0, 2.0), (28.0, 2.0));
        // Starts inside the lasso and runs far out of it.
        page.begin_stroke(p(5.0, 5.0));
        page.extend_stroke(&[p(30.0, 30.0), p(60.0, 5.0), p(90.0, 30.0)]);
        let clipped = page.end_stroke().unwrap();

        let lasso = [0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 0.0, 10.0];
        assert_eq!(page.strokes_in_lasso(&lasso), vec![inside]);
        assert!(!page.strokes_in_lasso(&lasso).contains(&outside));
        assert!(!page.strokes_in_lasso(&lasso).contains(&clipped));
    }

    #[test]
    fn moving_a_selection_shifts_its_strokes_and_undo_puts_them_back() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        let b = draw(&mut page, (0.0, 10.0), (10.0, 10.0));

        assert!(page.move_strokes(&[a, 999], 5.0, -3.0));
        assert_eq!(page.stroke(a).unwrap().points, vec![p(5.0, -3.0), p(15.0, -3.0)]);
        assert_eq!(page.stroke(b).unwrap().points, vec![p(0.0, 10.0), p(10.0, 10.0)]);

        assert_eq!(page.undo(), Undone::Ink);
        assert_eq!(page.stroke(a).unwrap().points, vec![p(0.0, 0.0), p(10.0, 0.0)]);
    }

    #[test]
    fn a_move_of_nothing_or_by_nothing_is_not_an_undo_step() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        assert!(!page.move_strokes(&[999], 5.0, 5.0));
        assert!(!page.move_strokes(&[a], 0.0, 0.0));
        page.undo(); // takes back the stroke, the only step
        assert!(!page.can_undo());
    }

    #[test]
    fn deleting_a_selection_can_be_undone() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        let b = draw(&mut page, (0.0, 10.0), (10.0, 10.0));
        let c = draw(&mut page, (0.0, 20.0), (10.0, 20.0));
        assert_eq!(page.delete_strokes(&[a, c]), 2);
        assert_eq!(ids(&page), vec![b]);
        page.undo();
        assert_eq!(ids(&page), vec![a, b, c]);
    }

    #[test]
    fn undo_walks_back_through_ink_and_outside_changes_in_order() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        page.record_external(7); // say, a line of typed text
        let b = draw(&mut page, (0.0, 10.0), (10.0, 10.0));

        assert_eq!(page.undo(), Undone::Ink);
        assert_eq!(ids(&page), vec![a]);
        assert_eq!(page.undo(), Undone::External(7));
        assert_eq!(ids(&page), vec![a]); // the core leaves outside changes to their owner
        assert_eq!(page.undo(), Undone::Ink);
        assert!(page.is_empty());
        assert_eq!(page.undo(), Undone::Nothing);
        let _ = b;
    }

    #[test]
    fn undo_drops_a_stroke_in_progress_before_taking_a_step_back() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        page.begin_stroke(p(0.0, 5.0));
        assert_eq!(page.undo(), Undone::Ink);
        assert!(page.is_empty());
        assert_eq!(page.end_stroke(), None);
        let _ = a;
    }

    #[test]
    fn history_forgets_its_oldest_steps_past_the_limit() {
        let mut page = Page::new();
        for i in 0..HISTORY_LIMIT + 5 {
            draw(&mut page, (0.0, i as f32), (10.0, i as f32));
        }
        let mut undone = 0;
        while page.undo() == Undone::Ink {
            undone += 1;
        }
        assert_eq!(undone, HISTORY_LIMIT);
        assert_eq!(page.strokes().len(), 5);
    }

    #[test]
    fn a_saved_page_reopens_with_the_same_ink_and_fresh_history() {
        let mut page = Page::new();
        let a = draw(&mut page, (0.0, 0.0), (10.0, 0.0));
        let b = draw(&mut page, (3.0, 4.0), (5.0, 6.0));

        let mut reopened = Page::from_bytes(&page.to_bytes()).unwrap();
        assert_eq!(reopened.strokes(), page.strokes());
        assert!(!reopened.can_undo());
        // New strokes do not collide with the ids already on the page.
        let c = draw(&mut reopened, (0.0, 20.0), (10.0, 20.0));
        assert!(c != a && c != b);
    }
}
