//! [[worldbuilding-pack]], [[B15]] leanCore.
//! The roads a history's settlements build to one another, and the ones that go to ruin.

use super::history::Sim;
use super::{Road, NONE};

impl Sim<'_> {
    /// Joins this year's new settlements to the nearest settlement or road, and one that has stood fifty years to any near
    /// one it can still only reach the long way around.
    pub(super) fn build_roads(&mut self) {
        for town in std::mem::take(&mut self.unlinked) {
            self.link(town, 1);
        }
        while let Some(town) = self.out.settlements.get(self.ripened).filter(|s| s.founded + 50 <= self.year) {
            let tile = town.tile;
            self.ripened += 1;
            self.link(tile, 3);
        }
    }

    /// Builds a road from a settlement to the first of its `near` nearest that needs one, along the easiest ground, or
    /// only the first stretch that is missing where roads run already.
    fn link(&mut self, town: u32, near: usize) {
        let grid = self.world.grid;
        if self.town_at[town as usize] == NONE || (near == 1 && self.roads_at[town as usize] > 0) {
            return;
        }
        let ruler = self.owner[town as usize];
        let foes: Vec<u32> =
            self.wars.iter().filter(|w| w.by == ruler || w.on == ruler).map(|w| w.by + w.on - ruler).collect();
        let (owner, roads_at, town_at) = (&self.owner, &self.roads_at, &self.town_at);
        let on_road = |t: u32| roads_at[t as usize] > 0;
        let limit = 9.0 * self.ground.pace;
        let mut ends: Vec<u32> = Vec::new();
        self.flood.run_by(
            &self.ground.ways,
            &[(town, 0.0)],
            |a, b, step| match () {
                _ if foes.contains(&owner[b as usize]) || grid.distance(a as usize, b as usize) > 1 => f64::INFINITY,
                _ if on_road(a) && on_road(b) => 0.4 * step,
                _ => step,
            },
            |t, cost, _| {
                if t != town && (town_at[t as usize] != NONE || (near == 1 && on_road(t))) {
                    ends.push(t);
                }
                cost < limit && ends.len() < near
            },
        );
        for end in ends {
            let way = self.flood.way_to(end);
            let missing = way.iter().filter(|t| !on_road(**t)).count();
            if near > 1 && 2 * missing < way.len() {
                continue;
            }
            let first = way.windows(2).position(|w| !on_road(w[1])).unwrap_or(0);
            let past = way.iter().skip(first + 1).position(|t| on_road(*t)).map_or(way.len(), |i| first + i + 2);
            let path = way[first..past].to_vec();
            for t in &path {
                self.roads_at[*t as usize] += 1;
            }
            self.serves.push([town, end]);
            self.out.roads.push(Road { built: self.year, lost: None, path });
            return;
        }
    }

    /// Gives up the roads with nobody left at either end, but for those a road still in use runs into.
    pub(super) fn ruin_roads(&mut self) {
        let standing: Vec<usize> = (0..self.serves.len()).filter(|i| self.out.roads[*i].lost.is_none()).collect();
        let lived_in = |i: &usize| self.serves[*i].iter().any(|t| self.town_at[*t as usize] != NONE);
        let (mut used, mut idle): (Vec<usize>, Vec<usize>) = standing.into_iter().partition(lived_in);
        let mut from = 0;
        while !idle.is_empty() && from < used.len() {
            let path = &self.out.roads[used[from]].path;
            let ends = [path[0], path[path.len() - 1]];
            let (kept, left) = idle.into_iter().partition(|i| ends.iter().any(|e| self.out.roads[*i].path.contains(e)));
            idle = left;
            used.extend::<Vec<usize>>(kept);
            from += 1;
        }
        for i in idle {
            self.out.roads[i].lost = Some(self.year);
            for t in &self.out.roads[i].path {
                self.roads_at[*t as usize] -= 1;
            }
        }
    }
}
