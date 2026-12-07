//! The geometry behind the tools: how far a point is from a stroke, whether a
//! point is inside a lasso, and how to thin out the samples of a stroke.

use crate::model::Point;

/// The squared distance from (px, py) to the segment from `a` to `b`.
pub fn distance_squared_to_segment(px: f32, py: f32, a: Point, b: Point) -> f32 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let length_squared = dx * dx + dy * dy;
    // How far along the segment the nearest point is, from 0 at `a` to 1 at `b`.
    let along = if length_squared == 0.0 {
        0.0
    } else {
        (((px - a.x) * dx + (py - a.y) * dy) / length_squared).clamp(0.0, 1.0)
    };
    let (nearest_x, nearest_y) = (a.x + along * dx, a.y + along * dy);
    (px - nearest_x).powi(2) + (py - nearest_y).powi(2)
}

/// The squared distance from (px, py) to the nearest part of a stroke's line.
pub fn distance_squared_to_polyline(px: f32, py: f32, points: &[Point]) -> f32 {
    match points {
        [] => f32::INFINITY,
        [only] => (px - only.x).powi(2) + (py - only.y).powi(2),
        _ => points
            .windows(2)
            .map(|pair| distance_squared_to_segment(px, py, pair[0], pair[1]))
            .fold(f32::INFINITY, f32::min),
    }
}

/// Whether (px, py) is inside the closed shape whose corners are given as
/// x, y pairs. The shape may cross itself, as a hand-drawn lasso often does;
/// a point counts as inside when a ray from it crosses the outline an odd
/// number of times.
pub fn is_inside_polygon(px: f32, py: f32, corners: &[f32]) -> bool {
    let count = corners.len() / 2;
    if count < 3 {
        return false;
    }
    let mut inside = false;
    let mut previous = count - 1;
    for current in 0..count {
        let (xc, yc) = (corners[current * 2], corners[current * 2 + 1]);
        let (xp, yp) = (corners[previous * 2], corners[previous * 2 + 1]);
        let straddles = (yc > py) != (yp > py);
        if straddles && px < (xp - xc) * (py - yc) / (yp - yc) + xc {
            inside = !inside;
        }
        previous = current;
    }
    inside
}

/// Drops samples that sit within `tolerance` of the line through their
/// neighbours (the Ramer-Douglas-Peucker method). A pen reports far more
/// samples than the shape of a stroke needs; fewer points make a page
/// smaller to store and faster to draw and search, and the stroke looks the
/// same. The first and last samples are always kept.
pub fn simplify(points: &[Point], tolerance: f32) -> Vec<Point> {
    if points.len() <= 2 {
        return points.to_vec();
    }
    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;

    // Ranges still to examine, instead of recursion: a long stroke must not
    // be able to overflow the small stack WebAssembly has.
    let mut ranges = vec![(0, points.len() - 1)];
    let tolerance_squared = tolerance * tolerance;
    while let Some((first, last)) = ranges.pop() {
        let mut farthest = first;
        let mut farthest_distance = 0.0;
        for index in first + 1..last {
            let distance =
                distance_squared_to_segment(points[index].x, points[index].y, points[first], points[last]);
            if distance > farthest_distance {
                farthest = index;
                farthest_distance = distance;
            }
        }
        if farthest_distance > tolerance_squared {
            keep[farthest] = true;
            ranges.push((first, farthest));
            ranges.push((farthest, last));
        }
    }
    points
        .iter()
        .zip(keep)
        .filter(|(_, kept)| *kept)
        .map(|(point, _)| *point)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(x: f32, y: f32) -> Point {
        Point::new(x, y, 0.5)
    }

    #[test]
    fn distance_to_a_segment_uses_its_nearest_point() {
        let (a, b) = (p(0.0, 0.0), p(10.0, 0.0));
        assert_eq!(distance_squared_to_segment(5.0, 3.0, a, b), 9.0); // above the middle
        assert_eq!(distance_squared_to_segment(-4.0, 3.0, a, b), 25.0); // beyond the start
        assert_eq!(distance_squared_to_segment(13.0, 4.0, a, b), 25.0); // beyond the end
        assert_eq!(distance_squared_to_segment(3.0, 4.0, a, a), 25.0); // a segment of no length
    }

    #[test]
    fn distance_to_a_stroke_handles_a_dot_and_a_line() {
        assert_eq!(distance_squared_to_polyline(3.0, 4.0, &[p(0.0, 0.0)]), 25.0);
        let corner = [p(0.0, 0.0), p(10.0, 0.0), p(10.0, 10.0)];
        assert_eq!(distance_squared_to_polyline(12.0, 5.0, &corner), 4.0);
        assert_eq!(distance_squared_to_polyline(0.0, 0.0, &[]), f32::INFINITY);
    }

    #[test]
    fn a_point_is_inside_a_square_lasso_or_not() {
        let square = [0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 0.0, 10.0];
        assert!(is_inside_polygon(5.0, 5.0, &square));
        assert!(!is_inside_polygon(15.0, 5.0, &square));
        assert!(!is_inside_polygon(5.0, -1.0, &square));
        // Two points do not enclose anything.
        assert!(!is_inside_polygon(1.0, 1.0, &[0.0, 0.0, 2.0, 2.0]));
    }

    #[test]
    fn a_lasso_with_a_dent_leaves_the_dent_outside() {
        // A "C" shape, open to the right.
        let c = [
            0.0, 0.0, 10.0, 0.0, 10.0, 3.0, 3.0, 3.0, 3.0, 7.0, 10.0, 7.0, 10.0, 10.0, 0.0, 10.0,
        ];
        assert!(is_inside_polygon(1.0, 5.0, &c)); // the spine
        assert!(!is_inside_polygon(7.0, 5.0, &c)); // the opening
    }

    #[test]
    fn simplifying_keeps_corners_and_drops_points_on_straight_runs() {
        // A straight run with a slight wobble, then a sharp corner.
        let stroke = [p(0.0, 0.0), p(1.0, 0.05), p(2.0, -0.05), p(3.0, 0.0), p(3.0, 5.0)];
        assert_eq!(
            simplify(&stroke, 0.2),
            vec![p(0.0, 0.0), p(3.0, 0.0), p(3.0, 5.0)]
        );
    }

    #[test]
    fn simplifying_leaves_short_strokes_alone_and_keeps_both_ends() {
        assert_eq!(simplify(&[p(1.0, 1.0)], 1.0), vec![p(1.0, 1.0)]);
        let line = [p(0.0, 0.0), p(5.0, 0.0), p(9.0, 0.0)];
        assert_eq!(simplify(&line, 0.5), vec![p(0.0, 0.0), p(9.0, 0.0)]);
    }

    #[test]
    fn simplifying_a_very_long_stroke_does_not_overflow_the_stack() {
        // A zigzag where every point matters.
        let zigzag: Vec<Point> = (0..20_000)
            .map(|i| p(i as f32, if i % 2 == 0 { 0.0 } else { 5.0 }))
            .collect();
        assert_eq!(simplify(&zigzag, 0.5).len(), zigzag.len());
    }
}
