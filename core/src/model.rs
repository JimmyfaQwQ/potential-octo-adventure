//! What a page of ink is made of.
//!
//! Coordinates are in page units: CSS pixels at zoom 1, with y pointing down.
//! The page has no edges (docs/spec.md, "无限大的草稿区域"), so any finite
//! coordinate is valid, including negative ones.

use serde::{Deserialize, Serialize};

/// One sample of the pen.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f32,
    pub y: f32,
    /// From 0 to 1. A mouse, which has no pressure, reports 0.5.
    pub pressure: f32,
}

impl Point {
    pub fn new(x: f32, y: f32, pressure: f32) -> Self {
        Self { x, y, pressure }
    }
}

/// One stroke of the pen, from touching the page to lifting off.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Stroke {
    /// Unique within a page and never reused, so that the page that draws
    /// strokes can keep things attached to them across edits.
    pub id: u32,
    /// Never empty. A tap is a stroke with one point, drawn as a dot.
    pub points: Vec<Point>,
}

/// An axis-aligned rectangle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub min_x: f32,
    pub min_y: f32,
    pub max_x: f32,
    pub max_y: f32,
}

impl Rect {
    /// The smallest rectangle holding every point, or None for no points.
    pub fn around(points: &[Point]) -> Option<Self> {
        let first = points.first()?;
        let mut rect = Rect {
            min_x: first.x,
            min_y: first.y,
            max_x: first.x,
            max_y: first.y,
        };
        for point in &points[1..] {
            rect.min_x = rect.min_x.min(point.x);
            rect.min_y = rect.min_y.min(point.y);
            rect.max_x = rect.max_x.max(point.x);
            rect.max_y = rect.max_y.max(point.y);
        }
        Some(rect)
    }

    pub fn union(self, other: Rect) -> Rect {
        Rect {
            min_x: self.min_x.min(other.min_x),
            min_y: self.min_y.min(other.min_y),
            max_x: self.max_x.max(other.max_x),
            max_y: self.max_y.max(other.max_y),
        }
    }

    /// Whether a circle at (x, y) could touch anything inside this rectangle.
    pub fn is_near(self, x: f32, y: f32, radius: f32) -> bool {
        x >= self.min_x - radius
            && x <= self.max_x + radius
            && y >= self.min_y - radius
            && y <= self.max_y + radius
    }
}

impl Stroke {
    pub fn bounds(&self) -> Rect {
        Rect::around(&self.points).expect("a stroke always has at least one point")
    }
}
