use super::{Card, Outcome};

#[derive(Clone, Copy)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}
impl Rect {
    fn from(card: &Card) -> Self {
        Self {
            x: card.number("x"),
            y: card.number("y"),
            w: card.number("w"),
            h: card.number("h"),
        }
    }
    fn overlaps_x(self, other: Self) -> bool {
        self.x < other.x + other.w && other.x < self.x + self.w
    }
}

// Same separation used when the MCP appends a Space or Bookmark to a canvas.
const BLOCK_GAP: f64 = 24.0;

pub(super) fn size_title(card: &mut Card, args: &serde_json::Value) {
    // Match the native title card's default height (including 12px body padding
    // on each side). Two H3 lines at 21px × 1.15 fit without internal scrolling.
    if args.get("h").is_none() && card.get("type") == "title" && card.get("level") == "h3" {
        card.set("h", card.number("h").max(112.0).to_string());
    }
}

pub(super) fn below(
    card: &mut Card,
    reference: &Card,
    neighbors: &[Card],
    args: &serde_json::Value,
) -> Outcome<()> {
    if args.get("y").is_some() || !args["placement"].is_null() {
        return Err("Use below sem y nem placement.".into());
    }
    if args
        .get("copyHeight")
        .is_some_and(|value| !value.is_boolean())
    {
        return Err("Informe copyHeight como true ou false.".into());
    }
    for (field, copy) in [("x", true), ("w", true), ("h", args["copyHeight"] == true)] {
        if copy && args.get(field).is_none() {
            card.set(field, reference.get(field).into());
        }
    }
    size_title(card, args);
    let rect = Rect::from(card);
    let reference = Rect::from(reference);
    if rect.w <= 0.0 || rect.h <= 0.0 || reference.w <= 0.0 || reference.h <= 0.0 {
        return Err("Use blocos com dimensões válidas para o alinhamento.".into());
    }
    let mut obstacles: Vec<_> = neighbors
        .iter()
        .filter(|card| card.stackable())
        .map(Rect::from)
        .filter(|target| rect.overlaps_x(*target))
        .collect();
    obstacles.sort_unstable_by(|a, b| a.y.total_cmp(&b.y));
    let mut y = reference.y + reference.h + BLOCK_GAP;
    for obstacle in obstacles {
        if obstacle.y >= y + rect.h + BLOCK_GAP {
            break;
        }
        y = y.max(obstacle.y + obstacle.h + BLOCK_GAP);
    }
    if !(-1_000_000.0..=1_000_000.0).contains(&y)
        || !(-1_000_000.0..=1_000_000.0).contains(&rect.x)
        || rect.w > 1_000_000.0
        || rect.h > 1_000_000.0
    {
        return Err("O alinhamento ultrapassaria os limites do canvas.".into());
    }
    card.set("y", y.to_string());
    Ok(())
}

pub(super) fn snap(cards: &mut [Card], index: usize) {
    let original = Rect::from(&cards[index]);
    if !cards[index].stackable() {
        return;
    }
    let mut offsets = [None::<f64>; 2];
    for (i, card) in cards.iter().enumerate() {
        if i == index || !card.stackable() {
            continue;
        }
        let target = Rect::from(card);
        for (axis, (pos, size, cross, depth, near, width, start, height)) in [
            (
                original.x, original.w, original.y, original.h, target.x, target.w, target.y,
                target.h,
            ),
            (
                original.y, original.h, original.x, original.w, target.y, target.h, target.x,
                target.w,
            ),
        ]
        .into_iter()
        .enumerate()
        {
            let gap = (start - cross - depth).max(cross - start - height).max(0.0);
            if gap > 64.0 {
                continue;
            }
            let options = [
                near - pos,
                near + width / 2.0 - pos - size / 2.0,
                near + width - pos - size,
                near - pos - size,
                near + width - pos,
            ];
            for offset in options.iter().take(if gap <= 8.0 { 5 } else { 3 }) {
                if offset.abs() <= 8.0 && offsets[axis].is_none_or(|old| offset.abs() < old.abs()) {
                    offsets[axis] = Some(*offset);
                }
            }
        }
    }
    for (key, value, offset) in [("x", original.x, offsets[0]), ("y", original.y, offsets[1])] {
        if let Some(offset) = offset {
            cards[index].set(
                key,
                (value + offset)
                    .clamp(-1_000_000.0, 1_000_000.0)
                    .to_string(),
            );
        }
    }
}

pub(super) fn insert(cards: &mut [Card], index: usize) -> Outcome<()> {
    if !cards[index].stackable() || !cards[index].get("groupId").is_empty() {
        return Err("Insira um bloco solto na coluna.".into());
    }
    let rect = Rect::from(&cards[index]);
    let mut targets: Vec<_> = cards
        .iter()
        .enumerate()
        .filter(|(i, card)| *i != index && card.stackable())
        .map(|(i, card)| (i, Rect::from(card)))
        .collect();
    if targets.iter().any(|(_, card)| {
        card.y < rect.y - 1e-6 && card.y + card.h > rect.y + 1e-6 && rect.overlaps_x(*card)
    }) {
        return Err("Use uma posição entre blocos, fora do bloco acima.".into());
    }
    targets.retain(|(_, card)| card.y >= rect.y - 1e-6 && rect.overlaps_x(*card));
    targets.sort_by(|(_, a), (_, b)| a.y.total_cmp(&b.y));
    let mut active = vec![rect];
    let mut furthest = rect.y + rect.h;
    for (i, mut card) in targets {
        if card.y >= furthest - 1e-6 {
            break;
        }
        active.retain(|r| r.y + r.h > card.y + 1e-6);
        let y = active
            .iter()
            .filter(|r| r.overlaps_x(card))
            .map(|r| r.y + r.h)
            .fold(card.y, f64::max);
        if y <= card.y + 1e-6 {
            continue;
        }
        cards[i].editable()?;
        if !cards[i].get("groupId").is_empty() {
            return Err("Um grupo impede deslocar os blocos.".into());
        }
        if y > 1_000_000.0 {
            return Err("O encaixe ultrapassaria o canvas.".into());
        }
        cards[i].set("y", y.to_string());
        card.y = y;
        furthest = furthest.max(y + card.h);
        active.push(card);
    }
    Ok(())
}
