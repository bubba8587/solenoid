//! [[worldbuilding-pack]], [[B15]] leanCore.
//! A grid of pointy-top hexes in rows, the odd ones half a hex to the right ("odd-r"). A tile is its place in reading
//! order, `row * cols + col`.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Grid {
    pub cols: usize,
    pub rows: usize,
}

/// How far apart two rows are, in hex widths: √3 / 2.
pub const ROW: f64 = 0.866_025_403_784_438_6;

const EVEN: [(i32, i32); 6] = [(1, 0), (0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1)];
const ODD: [(i32, i32); 6] = [(1, 0), (1, -1), (0, -1), (-1, 0), (0, 1), (1, 1)];

impl Grid {
    pub fn len(&self) -> usize {
        self.cols * self.rows
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn at(&self, tile: usize) -> (usize, usize) {
        (tile % self.cols, tile / self.cols)
    }

    pub fn tile(&self, col: i32, row: i32) -> Option<usize> {
        (col >= 0 && row >= 0 && (col as usize) < self.cols && (row as usize) < self.rows)
            .then(|| row as usize * self.cols + col as usize)
    }

    /// The tile's neighbors: east, then counterclockwise, those off the map left out.
    pub fn around(&self, tile: usize) -> impl Iterator<Item = usize> + '_ {
        let (c, r) = self.at(tile);
        let steps = if r % 2 == 0 { &EVEN } else { &ODD };
        steps.iter().filter_map(move |(dc, dr)| self.tile(c as i32 + dc, r as i32 + dr))
    }

    pub fn on_edge(&self, tile: usize) -> bool {
        let (c, r) = self.at(tile);
        c == 0 || r == 0 || c + 1 == self.cols || r + 1 == self.rows
    }

    /// The tile's center, in hex widths.
    pub fn center(&self, tile: usize) -> (f64, f64) {
        let (c, r) = self.at(tile);
        (c as f64 + 0.5 * (r % 2) as f64, r as f64 * ROW)
    }

    /// Steps between two tiles.
    pub fn distance(&self, a: usize, b: usize) -> usize {
        let axial = |t: usize| {
            let (c, r) = self.at(t);
            (c as i32 - (r as i32 - (r as i32 & 1)) / 2, r as i32)
        };
        let ((aq, ar), (bq, br)) = (axial(a), axial(b));
        let (dq, dr) = (aq - bq, ar - br);
        ((dq.abs() + dr.abs() + (dq + dr).abs()) / 2) as usize
    }

    /// Every tile within `reach` steps, the tile itself first and the rest by distance.
    pub fn within(&self, tile: usize, reach: usize) -> Vec<usize> {
        let mut out = vec![tile];
        let mut from = 0;
        for _ in 0..reach {
            let to = out.len();
            for i in from..to {
                for n in self.around(out[i]) {
                    // The disc is small, and a tile's ring neighbors are among the last few added.
                    if !out[from..].contains(&n) && !(from > 0 && out[..from].contains(&n)) {
                        out.push(n);
                    }
                }
            }
            from = to;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    const G: Grid = Grid { cols: 17, rows: 13 };

    #[test]
    fn neighbors_go_both_ways_and_sit_one_hex_apart() {
        for t in 0..G.len() {
            for n in G.around(t) {
                assert!(G.around(n).any(|b| b == t), "{t} {n}");
                assert_eq!(G.distance(t, n), 1);
                let ((ax, ay), (bx, by)) = (G.center(t), G.center(n));
                assert!(((ax - bx).hypot(ay - by) - 1.0).abs() < 1e-9);
            }
        }
        assert_eq!(G.around(5 * 17 + 5).count(), 6);
    }

    #[test]
    fn distance_is_the_steps_a_walk_takes() {
        for start in [0, 40, 110, 220] {
            let mut steps = vec![usize::MAX; G.len()];
            steps[start] = 0;
            let mut queue = VecDeque::from([start]);
            while let Some(t) = queue.pop_front() {
                for n in G.around(t) {
                    if steps[n] == usize::MAX {
                        steps[n] = steps[t] + 1;
                        queue.push_back(n);
                    }
                }
            }
            for (t, s) in steps.iter().enumerate() {
                assert_eq!(G.distance(start, t), *s);
            }
            let mut disc = G.within(start, 3);
            disc.sort_unstable();
            let near: Vec<usize> = (0..G.len()).filter(|t| steps[*t] <= 3).collect();
            assert_eq!(disc, near);
        }
    }
}
