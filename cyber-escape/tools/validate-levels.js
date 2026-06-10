const fs = require("fs");

const file = process.argv[2] || "index.html";
const maxSolutions = Number(process.argv[3] || 3);
const stateCap = Number(process.argv[4] || 120000);
const html = fs.readFileSync(file, "utf8");
const match = html.match(/const chapters=(\[[\s\S]*?\]);/);

if (!match) {
  throw new Error(`Could not find chapters data in ${file}`);
}

const chapters = Function(`return ${match[1].replace(/;$/, "")}`)();
const dirs = [];

for (let dy = -1; dy <= 1; dy++) {
  for (let dx = -1; dx <= 1; dx++) {
    if (dx || dy) dirs.push([dx, dy]);
  }
}

function posKey(x, y) {
  return `${x},${y}`;
}

function normalizeBlocks(blocks) {
  return blocks.map((b) => `${b.x},${b.y},${b.dir},${b.axis}`).join(";");
}

function stateKey(state) {
  return [
    state.x,
    state.y,
    state.energy,
    [...state.dead].sort().join(";"),
    normalizeBlocks(state.blocks),
  ].join("|");
}

function analyzeLevel(level) {
  let start = null;
  let core = null;
  const blocks = [];
  const portals = [];

  for (let y = 0; y < level.g.length; y++) {
    for (let x = 0; x < level.g[y].length; x++) {
      const tile = level.g[y][x];
      if (tile === "V") start = { x, y };
      if (tile === "C") core = { x, y };
      if (tile === "B") blocks.push({ x, y, dir: 1, axis: "x" });
      if (tile === "Y") blocks.push({ x, y, dir: 1, axis: "y" });
      if (tile === "P") portals.push({ x, y });
    }
  }

  const problems = [];
  const rowWidths = new Set(level.g.map((row) => row.length));
  if (rowWidths.size !== 1) problems.push("rows");
  if (!start) problems.push("start");
  if (!core) problems.push("core");
  if (![0, 2].includes(portals.length)) problems.push("portals");

  function inGrid(x, y) {
    return Boolean(level.g[y] && level.g[y][x] !== undefined);
  }

  function canPassGate(tile, energy) {
    return (
      (tile !== "O" && tile !== "X") ||
      (tile === "O" && energy % 2 === 0) ||
      (tile === "X" && Math.abs(energy % 2) === 1)
    );
  }

  function usePortal(x, y, dead, currentBlocks) {
    const index = portals.findIndex((p) => p.x === x && p.y === y);
    if (index < 0 || portals.length < 2) return { x, y };

    const target = portals[(index + 1) % portals.length];
    const targetKey = posKey(target.x, target.y);
    const occupied = currentBlocks.some((b) => b.x === target.x && b.y === target.y);

    if (dead.has(targetKey) || occupied) return { x, y };
    return { x: target.x, y: target.y };
  }

  function updateBlocks(player, dead, currentBlocks) {
    const nextBlocks = currentBlocks.map((b) => ({ ...b }));

    nextBlocks.forEach((block) => {
      let nx = block.x + (block.axis === "x" ? block.dir : 0);
      let ny = block.y + (block.axis === "y" ? block.dir : 0);
      const occupied = (x, y) =>
        nextBlocks.some((other) => other !== block && other.x === x && other.y === y);
      let blocked =
        !inGrid(nx, ny) ||
        level.g[ny][nx] === "#" ||
        dead.has(posKey(nx, ny)) ||
        (player.x === nx && player.y === ny) ||
        occupied(nx, ny);

      if (blocked) {
        block.dir *= -1;
        nx = block.x + (block.axis === "x" ? block.dir : 0);
        ny = block.y + (block.axis === "y" ? block.dir : 0);
      }

      if (
        inGrid(nx, ny) &&
        level.g[ny][nx] !== "#" &&
        !dead.has(posKey(nx, ny)) &&
        !(player.x === nx && player.y === ny) &&
        !occupied(nx, ny)
      ) {
        block.x = nx;
        block.y = ny;
      }
    });

    return nextBlocks;
  }

  const queue = [
    {
      x: start.x,
      y: start.y,
      energy: level.e,
      dead: new Set(),
      blocks,
      path: [],
      specials: new Set(),
    },
  ];
  const seen = new Set([stateKey(queue[0])]);
  const solutions = [];

  while (queue.length && seen.size < stateCap && solutions.length < maxSolutions) {
    const state = queue.shift();

    for (const [dx, dy] of dirs) {
      const targetX = state.x + dx;
      const targetY = state.y + dy;

      if (!inGrid(targetX, targetY)) continue;

      const tile = level.g[targetY][targetX];
      const key = posKey(targetX, targetY);

      if (tile === "#") continue;
      if (state.dead.has(key)) continue;
      if (state.blocks.some((b) => b.x === targetX && b.y === targetY)) continue;
      if (!canPassGate(tile, state.energy)) continue;

      let energy = state.energy - 1;
      const specials = new Set(state.specials);

      if (tile === "E") {
        energy += 2;
        specials.add("E");
      } else if (tile === "T") {
        energy -= 2;
        specials.add("T");
      } else if (tile === "O" || tile === "X" || tile === "P") {
        specials.add(tile);
      }

      const dead = new Set(state.dead);
      dead.add(posKey(state.x, state.y));

      const portalTarget = tile === "P" ? usePortal(targetX, targetY, dead, state.blocks) : { x: targetX, y: targetY };
      const player = { x: portalTarget.x, y: portalTarget.y };
      const nextBlocks = updateBlocks(player, dead, state.blocks);
      const path = state.path.concat([{ x: targetX, y: targetY, tile, energy, px: player.x, py: player.y }]);

      if (player.x === core.x && player.y === core.y) {
        if (energy === 0) {
          solutions.push({ path, specials: [...specials] });
        }
        continue;
      }

      if (energy <= 0) continue;

      const next = { x: player.x, y: player.y, energy, dead, blocks: nextBlocks, path, specials };
      const nextKey = stateKey(next);

      if (!seen.has(nextKey)) {
        seen.add(nextKey);
        queue.push(next);
      }
    }
  }

  return {
    problems,
    solutions,
    capped: queue.length > 0 && seen.size >= stateCap,
    seen: seen.size,
  };
}

let hasIssue = false;

chapters.forEach((chapter) => {
  console.log(`\n${chapter.name} - ${chapter.note}`);

  chapter.levels.forEach((level, index) => {
    const result = analyzeLevel(level);
    const count = result.solutions.length >= maxSolutions ? `${maxSolutions}+` : String(result.solutions.length);
    const best = result.solutions[0];
    const specials = best ? best.specials.join("") || "-" : "-";
    const flags = [];

    if (result.problems.length) flags.push(`BAD:${result.problems.join(",")}`);
    if (result.solutions.length === 0) flags.push("NO-SOLUTION");
    if (result.solutions.length > 2) flags.push("TOO-MANY");
    if (best && best.specials.length === 0 && /[ETBOXYP]/.test(level.g.join(""))) flags.push("SPECIAL-OPTIONAL");
    if (result.capped) flags.push(`CAPPED:${result.seen}`);
    if (flags.length) hasIssue = true;

    console.log(
      `${String(index + 1).padStart(2, "0")} e=${String(level.e).padStart(2, "0")} ` +
        `solutions=${count} bestMoves=${best ? best.path.length : "-"} specials=${specials} ${flags.join(" ")}`
    );
  });
});

if (hasIssue) {
  process.exitCode = 1;
}
