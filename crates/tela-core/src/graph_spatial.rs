use std::f32::consts::TAU;

use crate::graph::{EdgeKind, GraphOptions, NodeKind, WorkspaceGraph};

const GOLDEN_ANGLE: f32 = 2.399_963;
type Position = [f32; 3];

fn orbit(center: Position, angle: f32, rise: f32, radius: f32) -> Position {
    let (sin, cos) = angle.sin_cos();
    [
        center[0] + radius * cos * 1.06,
        center[1] + radius * rise,
        center[2] + radius * sin * 0.96,
    ]
}

fn place_spaces(
    positions: &mut [Position],
    spaces: &[usize],
    center: Position,
    mass: &[usize],
    spacing: f32,
    level: usize,
    phase: f32,
) {
    let richest = spaces.iter().map(|&index| mass[index]).max().unwrap_or(0) as f32;
    let room = if level == 0 {
        (106.0 + 24.0 * richest.cbrt()) * (spaces.len() as f32).powf(0.25)
    } else {
        (54.0 + 19.0 * richest.cbrt()) * (0.74 + 0.23 * (spaces.len() as f32).sqrt())
    };
    for (slot, &index) in spaces.iter().enumerate() {
        let seed = phase + (slot + 1) as f32 * GOLDEN_ANGLE;
        let angle = phase + TAU * slot as f32 / spaces.len() as f32 + seed.cos() * 0.16;
        let radius = room * spacing * (0.90 + seed.sin() * 0.22);
        let height = (seed * 1.73).sin() * if level == 0 { 0.24 } else { 0.36 };
        positions[index] = orbit(center, angle, height, radius);
    }
}

pub fn position(graph: &WorkspaceGraph, options: GraphOptions) -> Vec<Position> {
    let count = graph.nodes.len();
    let mut children = vec![Vec::new(); count];
    let mut parents = vec![None; count];
    let mut mass = vec![1usize; count];
    for edge in &graph.edges {
        if edge.kind == EdgeKind::Folder {
            children[edge.source].push(edge.target);
            parents[edge.target] = Some(edge.source);
        }
    }
    for node in &graph.nodes {
        if let Some(parent) = node.orbit_parent {
            mass[parent] += 1;
        }
    }
    let roots: Vec<_> = graph
        .nodes
        .iter()
        .enumerate()
        .filter_map(|(index, node)| {
            (node.kind == NodeKind::Folder && parents[index].is_none()).then_some(index)
        })
        .collect();
    let mut hierarchy: Vec<_> = roots.iter().map(|&index| (index, 0usize)).collect();
    let mut cursor = 0;
    while let Some(&(index, level)) = hierarchy.get(cursor) {
        hierarchy.extend(children[index].iter().map(|&index| (index, level + 1)));
        cursor += 1;
    }
    for &(index, _) in hierarchy.iter().rev() {
        mass[index] += children[index]
            .iter()
            .map(|&child| mass[child])
            .sum::<usize>();
    }

    let distance = options.distance.clamp(45.0, 180.0) / 100.0;
    let repulsion = options.repulsion.clamp(20.0, 200.0) / 100.0;
    let spacing = (distance * (0.75 + 0.25 * repulsion)) as f32;
    let grouping = (1.16 - options.cluster.clamp(0.0, 180.0) / 360.0) as f32;
    let mut positions = vec![[0.0; 3]; count];
    if roots.len() > 1 {
        place_spaces(&mut positions, &roots, [0.0; 3], &mass, spacing, 0, -0.18);
    }
    // Every Space anchors its own system, including branches below the first level.
    for (index, level) in hierarchy {
        let center = positions[index];
        let phase = if children[index].len() == 1 {
            // A lone child extends its branch instead of folding back toward the grandparent.
            parents[index].map_or(-0.18, |parent| {
                (center[2] - positions[parent][2]).atan2(center[0] - positions[parent][0])
            })
        } else if level == 0 {
            -0.18
        } else {
            index as f32 * GOLDEN_ANGLE
        };
        place_spaces(
            &mut positions,
            &children[index],
            center,
            &mass,
            spacing * if level == 0 { 1.0 } else { grouping },
            level,
            phase,
        );
    }

    let mut slots = vec![0usize; count];
    for (index, node) in graph.nodes.iter().enumerate() {
        if let Some(parent) = node.orbit_parent {
            let slot = slots[parent];
            slots[parent] += 1;
            let angle = (slot + parent) as f32 * GOLDEN_ANGLE;
            let radius = (16.0
                + graph.nodes[parent].radius as f32 * 0.48
                + 10.5 * ((slot + 1) as f32).sqrt())
                * (0.91 + (angle * 1.61).sin() * 0.17)
                * spacing;
            positions[index] = orbit(
                positions[parent],
                angle,
                (angle * 1.87 + 0.7).sin() * 0.38,
                radius,
            );
        }
    }
    positions
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Workspace;

    #[test]
    fn related_spaces_form_nested_systems_and_cards_use_varied_orbits() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::open(dir.path()).unwrap();
        for (i, path) in ["", "atlas/", "atlas/inner/", "atlas/inner/leaf/", "far/"]
            .into_iter()
            .enumerate()
        {
            let mut board = format!("---\nid: b_{i}\ntitle: Space {i}\n---\n\n");
            if i == 2 {
                for j in 0..8 {
                    board.push_str(&format!("::: card id=c_{j} type=note\nObjeto\n:::\n"));
                }
            }
            workspace
                .write_text(&format!("{path}board.md"), &board)
                .unwrap();
        }
        let graph = workspace
            .graph(
                &[],
                GraphOptions {
                    spatial: true,
                    ..GraphOptions::default()
                },
            )
            .unwrap();
        let positions = graph.spatial_positions.as_ref().unwrap();
        let find = |path: &[&str]| {
            graph
                .nodes
                .iter()
                .position(|node| {
                    node.kind == NodeKind::Folder
                        && node
                            .path
                            .iter()
                            .map(String::as_str)
                            .eq(path.iter().copied())
                })
                .unwrap()
        };
        let distance = |a: usize, b: usize| {
            positions[a]
                .iter()
                .zip(positions[b])
                .map(|(a, b)| (a - b).powi(2))
                .sum::<f32>()
                .sqrt()
        };
        let root = find(&[]);
        let outer = find(&["atlas"]);
        let middle = find(&["atlas", "inner"]);
        let leaf = find(&["atlas", "inner", "leaf"]);
        assert!(distance(root, outer) > distance(outer, middle));
        assert!(distance(middle, leaf) < distance(outer, leaf));
        let objects: Vec<_> = graph
            .nodes
            .iter()
            .enumerate()
            .filter_map(|(i, node)| (node.orbit_parent == Some(middle)).then_some(i))
            .collect();
        assert_eq!(objects.len(), 8);
        let radii: Vec<_> = objects
            .iter()
            .map(|&index| distance(middle, index))
            .collect();
        let min = radii.iter().copied().fold(f32::INFINITY, f32::min);
        let max = radii.iter().copied().fold(0.0, f32::max);
        assert!(max - min > 10.0);
        assert!(objects
            .iter()
            .any(|&index| positions[index][1] > positions[middle][1] + 5.0));
        assert!(objects
            .iter()
            .any(|&index| positions[index][1] < positions[middle][1] - 5.0));
    }
}
