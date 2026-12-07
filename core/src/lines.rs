//! Grouping what is on a page into lines, and numbering them.
//!
//! The companion points at a line by a number printed beside it
//! (docs/engineering.md, "给伴侣看一页"). So "a line" has to mean what a
//! student would call one: a row of writing, even when two columns sit side
//! by side, and a diagram as a whole rather than sliced into rows.
//!
//! The input is rectangles, one per thing on the page: each stroke's bounds,
//! and one rectangle for each line of typed text (which lives outside the
//! core). The grouping only looks at rectangles, so ink and typing are
//! treated alike.
//!
//! How it works, in three steps:
//!
//! 1. Estimate the size of the handwriting: the median height of the things
//!    on the page.
//! 2. Anything much taller than that is the start of a figure (a diagram, a
//!    big bracket). A figure takes in everything whose centre lies inside
//!    it, and is one line.
//! 3. Everything else joins the line whose vertical middle it sits on, unless
//!    that line is far away sideways, which is how two columns stay apart.
//!
//! Known limit: the parts of a tall fraction (numerator, bar, denominator)
//! can come out as separate lines. Notes then attach to one part of it.

use crate::model::Rect;

/// Things shorter than this are dots, dashes and decimal points; they say
/// nothing about the size of the handwriting.
const MIN_HEIGHT_FOR_SIZE: f32 = 4.0;
/// The handwriting size used when a page has nothing to measure.
const DEFAULT_SIZE: f32 = 24.0;
/// A thing this many times taller than the handwriting starts a figure.
const FIGURE_FACTOR: f32 = 3.0;
/// A thing joins a line when its middle is within this many handwriting
/// sizes of the line's middle.
const BAND_FACTOR: f32 = 0.6;
/// A sideways gap of more than this many handwriting sizes splits a line in
/// two. Words are closer than this; columns are further apart.
const COLUMN_GAP_FACTOR: f32 = 5.0;

#[derive(Clone, Debug, PartialEq)]
pub struct Lines {
    /// The rectangle around each line, in reading order. Line number N is
    /// `rects[N - 1]`.
    pub rects: Vec<Rect>,
    /// For each input rectangle, the number of the line it is in (1 or more).
    pub line_of: Vec<u32>,
}

fn height(rect: Rect) -> f32 {
    rect.max_y - rect.min_y
}

fn middle_y(rect: Rect) -> f32 {
    (rect.min_y + rect.max_y) / 2.0
}

fn middle_x(rect: Rect) -> f32 {
    (rect.min_x + rect.max_x) / 2.0
}

/// How far apart two rectangles are sideways; 0 when they overlap sideways.
fn sideways_gap(a: Rect, b: Rect) -> f32 {
    (a.min_x - b.max_x).max(b.min_x - a.max_x).max(0.0)
}

fn overlaps(a: Rect, b: Rect) -> bool {
    a.min_x <= b.max_x && b.min_x <= a.max_x && a.min_y <= b.max_y && b.min_y <= a.max_y
}

/// The median height of the things tall enough to measure.
fn handwriting_size(rects: &[Rect]) -> f32 {
    let mut heights: Vec<f32> = rects
        .iter()
        .map(|rect| height(*rect))
        .filter(|h| *h >= MIN_HEIGHT_FOR_SIZE)
        .collect();
    if heights.is_empty() {
        return DEFAULT_SIZE;
    }
    heights.sort_by(|a, b| a.total_cmp(b));
    heights[heights.len() / 2]
}

/// A line being built.
struct Building {
    rect: Rect,
    /// The vertical middle of the line: the mean of its members' middles.
    middle: f32,
    members: Vec<usize>,
    is_figure: bool,
}

impl Building {
    fn add(&mut self, index: usize, rect: Rect) {
        self.rect = self.rect.union(rect);
        let count = self.members.len() as f32;
        self.middle = (self.middle * count + middle_y(rect)) / (count + 1.0);
        self.members.push(index);
    }
}

pub fn group_into_lines(rects: &[Rect]) -> Lines {
    let size = handwriting_size(rects);
    let mut lines: Vec<Building> = Vec::new();
    let mut placed = vec![false; rects.len()];

    // Step 2: figures. Tall things that touch each other are one figure.
    for (index, rect) in rects.iter().enumerate() {
        if height(*rect) <= FIGURE_FACTOR * size {
            continue;
        }
        placed[index] = true;
        match lines.iter_mut().find(|line| overlaps(line.rect, *rect)) {
            Some(figure) => figure.add(index, *rect),
            None => lines.push(Building {
                rect: *rect,
                middle: middle_y(*rect),
                members: vec![index],
                is_figure: true,
            }),
        }
    }
    // Figures that grew into each other are one figure.
    let mut merged = true;
    while merged {
        merged = false;
        'search: for a in 0..lines.len() {
            for b in a + 1..lines.len() {
                if overlaps(lines[a].rect, lines[b].rect) {
                    let absorbed = lines.remove(b);
                    for index in absorbed.members {
                        lines[a].add(index, rects[index]);
                    }
                    merged = true;
                    break 'search;
                }
            }
        }
    }
    // Labels, arrows and the like inside a figure belong to it.
    for (index, rect) in rects.iter().enumerate() {
        if placed[index] {
            continue;
        }
        let (x, y) = (middle_x(*rect), middle_y(*rect));
        if let Some(figure) = lines.iter_mut().find(|line| {
            x >= line.rect.min_x && x <= line.rect.max_x && y >= line.rect.min_y && y <= line.rect.max_y
        }) {
            // The figure's own rectangle stays as the tall strokes drew it.
            figure.members.push(index);
            placed[index] = true;
        }
    }

    // Step 3: rows of writing. Going from the top down and left to right
    // means a line's first members set its middle before stragglers arrive.
    let mut rest: Vec<usize> = (0..rects.len()).filter(|index| !placed[*index]).collect();
    rest.sort_by(|a, b| {
        middle_y(rects[*a])
            .total_cmp(&middle_y(rects[*b]))
            .then(rects[*a].min_x.total_cmp(&rects[*b].min_x))
    });
    for index in rest {
        let rect = rects[index];
        let nearest = lines
            .iter_mut()
            .filter(|line| !line.is_figure)
            .filter(|line| (middle_y(rect) - line.middle).abs() <= BAND_FACTOR * size)
            .filter(|line| sideways_gap(line.rect, rect) <= COLUMN_GAP_FACTOR * size)
            .min_by(|a, b| {
                (middle_y(rect) - a.middle)
                    .abs()
                    .total_cmp(&(middle_y(rect) - b.middle).abs())
            });
        match nearest {
            Some(line) => line.add(index, rect),
            None => lines.push(Building {
                rect,
                middle: middle_y(rect),
                members: vec![index],
                is_figure: false,
            }),
        }
    }

    // Reading order: top to bottom, and left to right for lines level with
    // each other. Lines are first put in rows by height, then each row is
    // read from the left. (Comparing pairs with "are these two level?" would
    // not give a consistent order: A level with B and B with C does not make
    // A level with C.)
    lines.sort_by(|a, b| a.middle.total_cmp(&b.middle));
    let mut ordered: Vec<(u32, Building)> = Vec::with_capacity(lines.len());
    let mut row = 0;
    let mut row_top = f32::NEG_INFINITY;
    for line in lines {
        if line.middle - row_top > BAND_FACTOR * size {
            row += 1;
            row_top = line.middle;
        }
        ordered.push((row, line));
    }
    ordered.sort_by(|(row_a, a), (row_b, b)| row_a.cmp(row_b).then(a.rect.min_x.total_cmp(&b.rect.min_x)));
    let lines: Vec<Building> = ordered.into_iter().map(|(_, line)| line).collect();

    let mut line_of = vec![0; rects.len()];
    for (number, line) in lines.iter().enumerate() {
        for index in &line.members {
            line_of[*index] = number as u32 + 1;
        }
    }
    Lines {
        rects: lines.iter().map(|line| line.rect).collect(),
        line_of,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(min_x: f32, min_y: f32, max_x: f32, max_y: f32) -> Rect {
        Rect {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    /// A row of letter-sized boxes: `count` of them, 20 tall, starting at (x, y).
    fn row(x: f32, y: f32, count: usize) -> Vec<Rect> {
        (0..count)
            .map(|i| rect(x + i as f32 * 18.0, y, x + i as f32 * 18.0 + 14.0, y + 20.0))
            .collect()
    }

    #[test]
    fn an_empty_page_has_no_lines() {
        let lines = group_into_lines(&[]);
        assert!(lines.rects.is_empty());
        assert!(lines.line_of.is_empty());
    }

    #[test]
    fn rows_of_writing_are_numbered_from_the_top() {
        let mut page = row(100.0, 100.0, 8);
        page.extend(row(100.0, 150.0, 5));
        page.extend(row(100.0, 200.0, 3));
        let lines = group_into_lines(&page);

        assert_eq!(lines.rects.len(), 3);
        assert_eq!(&lines.line_of[..8], &[1; 8]);
        assert_eq!(&lines.line_of[8..13], &[2; 5]);
        assert_eq!(&lines.line_of[13..], &[3; 3]);
        assert_eq!(lines.rects[0], rect(100.0, 100.0, 240.0, 120.0));
    }

    #[test]
    fn the_order_strokes_were_drawn_in_does_not_matter() {
        // The third line was written first, then the first, then the second.
        let mut page = row(100.0, 200.0, 3);
        page.extend(row(100.0, 100.0, 4));
        page.extend(row(100.0, 150.0, 2));
        let lines = group_into_lines(&page);
        assert_eq!(lines.line_of, vec![3, 3, 3, 1, 1, 1, 1, 2, 2]);
    }

    #[test]
    fn small_marks_join_the_line_they_sit_on() {
        let mut page = row(100.0, 100.0, 6);
        page.push(rect(150.0, 109.0, 158.0, 111.0)); // a minus sign, mid-height
        page.push(rect(170.0, 117.0, 172.0, 119.0)); // a decimal point, on the baseline
        page.push(rect(190.0, 96.0, 196.0, 104.0)); // an exponent, raised
        page.extend(row(100.0, 150.0, 4));
        let lines = group_into_lines(&page);
        assert_eq!(lines.rects.len(), 2);
        assert_eq!(&lines.line_of[6..9], &[1, 1, 1]);
    }

    #[test]
    fn slanted_writing_stays_one_line() {
        // Each letter sits 2 lower than the one before: 22 down over 12 letters.
        let page: Vec<Rect> = (0..12)
            .map(|i| {
                rect(
                    100.0 + i as f32 * 18.0,
                    100.0 + i as f32 * 2.0,
                    114.0 + i as f32 * 18.0,
                    120.0 + i as f32 * 2.0,
                )
            })
            .collect();
        let lines = group_into_lines(&page);
        assert_eq!(lines.rects.len(), 1);
    }

    #[test]
    fn two_columns_side_by_side_are_separate_lines_read_left_to_right() {
        let mut page = row(100.0, 100.0, 5); // left column, first row
        page.extend(row(500.0, 100.0, 5)); // right column, level with it
        page.extend(row(100.0, 150.0, 5));
        page.extend(row(500.0, 150.0, 5));
        let lines = group_into_lines(&page);

        assert_eq!(lines.rects.len(), 4);
        assert_eq!(lines.line_of[0], 1); // top left
        assert_eq!(lines.line_of[5], 2); // top right
        assert_eq!(lines.line_of[10], 3); // bottom left
        assert_eq!(lines.line_of[15], 4); // bottom right
    }

    #[test]
    fn a_wide_gap_inside_a_sentence_does_not_split_it_but_a_column_gap_does() {
        // 60 is three letter-heights: a generous space, still one line.
        let spaced = [rect(100.0, 100.0, 160.0, 120.0), rect(220.0, 100.0, 280.0, 120.0)];
        assert_eq!(group_into_lines(&spaced).rects.len(), 1);
        // 140 is seven letter-heights: another column.
        let columns = [rect(100.0, 100.0, 160.0, 120.0), rect(300.0, 100.0, 360.0, 120.0)];
        assert_eq!(group_into_lines(&columns).rects.len(), 2);
    }

    #[test]
    fn a_diagram_is_one_line_with_its_labels_and_arrows() {
        let mut page = row(100.0, 100.0, 6); // a line of writing above
        page.extend(row(100.0, 140.0, 6));
        page.extend(row(100.0, 180.0, 6));
        page.push(rect(100.0, 240.0, 300.0, 380.0)); // the incline, drawn in one stroke
        page.push(rect(150.0, 300.0, 170.0, 318.0)); // a label inside it
        page.push(rect(200.0, 260.0, 240.0, 275.0)); // an arrow inside it
        page.extend(row(100.0, 420.0, 4)); // writing below
        let lines = group_into_lines(&page);

        assert_eq!(lines.rects.len(), 5);
        let figure = lines.line_of[18];
        assert_eq!(figure, 4);
        assert_eq!(&lines.line_of[19..21], &[figure, figure]);
        assert_eq!(lines.rects[3], rect(100.0, 240.0, 300.0, 380.0));
        assert_eq!(lines.line_of[21], 5);
    }

    #[test]
    fn tall_strokes_that_cross_make_one_figure() {
        let mut page = row(100.0, 100.0, 6);
        page.extend(row(100.0, 140.0, 6));
        page.push(rect(100.0, 200.0, 110.0, 400.0)); // a vertical axis
        page.push(rect(100.0, 300.0, 400.0, 400.0)); // a curve that meets it
        let lines = group_into_lines(&page);
        assert_eq!(lines.rects.len(), 3);
        assert_eq!(lines.line_of[12], lines.line_of[13]);
    }

    #[test]
    fn typed_lines_and_ink_are_grouped_alike() {
        // A typed line is one wide rectangle; ink beside it joins the same line.
        let page = [
            rect(100.0, 100.0, 380.0, 122.0), // typed: "Ep = mgh"
            rect(400.0, 102.0, 414.0, 120.0), // ink written after it
            rect(100.0, 150.0, 300.0, 172.0), // the next typed line
        ];
        let lines = group_into_lines(&page);
        assert_eq!(lines.line_of, vec![1, 1, 2]);
    }

    #[test]
    fn every_input_gets_a_line_and_numbers_have_no_gaps() {
        let mut page = row(50.0, 50.0, 7);
        page.extend(row(600.0, 55.0, 3));
        page.push(rect(50.0, 120.0, 400.0, 300.0));
        page.extend(row(50.0, 340.0, 9));
        let lines = group_into_lines(&page);
        assert!(lines.line_of.iter().all(|number| *number >= 1));
        let highest = *lines.line_of.iter().max().unwrap();
        assert_eq!(highest as usize, lines.rects.len());
        for number in 1..=highest {
            assert!(lines.line_of.contains(&number));
        }
    }
}
