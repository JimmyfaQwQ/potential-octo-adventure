//! How a page is stored.
//!
//! The first byte is the format version. The rest is the page encoded with
//! postcard, a compact binary encoding. When the format changes, the version
//! goes up and this file learns to read the old one too, so pages students
//! saved earlier keep opening.

use crate::model::Stroke;
use serde::{Deserialize, Serialize};

/// The version this build writes.
pub const FORMAT_VERSION: u8 = 1;

/// What is saved: the strokes and the counter that gives out stroke ids.
/// Undo history is not saved; reopening a page starts with nothing to undo.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub struct SavedPage {
    pub next_id: u32,
    pub strokes: Vec<Stroke>,
}

#[derive(Debug, PartialEq)]
pub enum FormatError {
    /// There were no bytes at all.
    Empty,
    /// The page was written by a newer build than this one.
    UnknownVersion(u8),
    /// The bytes after the version are not a page.
    Damaged,
}

impl std::fmt::Display for FormatError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FormatError::Empty => write!(f, "the saved page is empty"),
            FormatError::UnknownVersion(version) => {
                write!(
                    f,
                    "the saved page uses format {version}, which this build cannot read"
                )
            }
            FormatError::Damaged => write!(f, "the saved page is damaged"),
        }
    }
}

pub fn encode(page: &SavedPage) -> Vec<u8> {
    let mut bytes = vec![FORMAT_VERSION];
    let body = postcard::to_allocvec(page).expect("a page of plain numbers always encodes");
    bytes.extend_from_slice(&body);
    bytes
}

pub fn decode(bytes: &[u8]) -> Result<SavedPage, FormatError> {
    let (&version, body) = bytes.split_first().ok_or(FormatError::Empty)?;
    match version {
        1 => {
            let page: SavedPage = postcard::from_bytes(body).map_err(|_| FormatError::Damaged)?;
            // A stroke with no points cannot be drawn or hit; the rest of the
            // core relies on there being none.
            if page.strokes.iter().any(|stroke| stroke.points.is_empty()) {
                return Err(FormatError::Damaged);
            }
            Ok(page)
        }
        other => Err(FormatError::UnknownVersion(other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Point;

    fn sample() -> SavedPage {
        SavedPage {
            next_id: 3,
            strokes: vec![
                Stroke {
                    id: 1,
                    points: vec![Point::new(1.5, -2.0, 0.5), Point::new(3.0, 4.25, 0.8)],
                },
                Stroke {
                    id: 2,
                    points: vec![Point::new(100.0, 200.0, 1.0)],
                },
            ],
        }
    }

    #[test]
    fn a_page_comes_back_exactly_as_it_was_saved() {
        let bytes = encode(&sample());
        assert_eq!(bytes[0], FORMAT_VERSION);
        assert_eq!(decode(&bytes), Ok(sample()));
    }

    #[test]
    fn an_empty_page_can_be_saved() {
        let empty = SavedPage {
            next_id: 1,
            strokes: vec![],
        };
        assert_eq!(decode(&encode(&empty)), Ok(empty));
    }

    #[test]
    fn bytes_that_are_not_a_page_are_refused_with_a_reason() {
        assert_eq!(decode(&[]), Err(FormatError::Empty));
        assert_eq!(decode(&[9, 1, 2, 3]), Err(FormatError::UnknownVersion(9)));
        let mut cut_short = encode(&sample());
        cut_short.truncate(cut_short.len() - 3);
        assert_eq!(decode(&cut_short), Err(FormatError::Damaged));
    }

    #[test]
    fn a_stroke_without_points_counts_as_damage() {
        let bad = SavedPage {
            next_id: 2,
            strokes: vec![Stroke {
                id: 1,
                points: vec![],
            }],
        };
        assert_eq!(decode(&encode(&bad)), Err(FormatError::Damaged));
    }
}
