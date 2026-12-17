// Fit Curve for Fontra
//
// Sets both handles of the selected cubic segments to the same relative length.
// 0% is a handle sitting on its node, 100% is the point where the two handle
// lines cross. Directions never change, so tangents and extremes are kept.

const NUM_LEVELS = 8;
const DEFAULTS = { min: 58, max: 76 };
const STORAGE_KEY = "fontra-plugin-fit-curve";

// If the crossing point is further away than this many times the distance
// between the nodes, the handles are treated as parallel.
const MAX_REACH = 10;

// ---------------------------------------------------------------------------
// Geometry. A segment is [x0, y0, hx0, hy0, hx1, hy1, x1, y1].
// ---------------------------------------------------------------------------

// Returns { tx, ty, s, u }: the crossing point, and the current relative length
// of the first and second handle. Returns null if the handles do not meet.
export function measureSegment([x0, y0, hx0, hy0, hx1, hy1, x1, y1]) {
  let dx0 = hx0 - x0;
  let dy0 = hy0 - y0;
  let dx1 = hx1 - x1;
  let dy1 = hy1 - y1;
  const retracted0 = !dx0 && !dy0;
  const retracted1 = !dx1 && !dy1;
  if (retracted0 && retracted1) {
    return null;
  }
  // The tangent at a node with a retracted handle points at the other handle
  if (retracted0) {
    dx0 = hx1 - x0;
    dy0 = hy1 - y0;
  } else if (retracted1) {
    dx1 = hx0 - x1;
    dy1 = hy0 - y1;
  }

  const cross = dx0 * dy1 - dy0 * dx1;
  if (Math.abs(cross) < 1e-9) {
    return null;
  }
  const cx = x1 - x0;
  const cy = y1 - y0;
  // Distance to the crossing point, in multiples of each handle vector
  const a = (cx * dy1 - cy * dx1) / cross;
  const b = (cx * dy0 - cy * dx0) / cross;
  if (!(a > 1e-9 && b > 1e-9)) {
    return null; // S-shaped, or the handles point away from each other
  }
  const reach = Math.max(a * Math.hypot(dx0, dy0), b * Math.hypot(dx1, dy1));
  if (reach > MAX_REACH * Math.hypot(cx, cy)) {
    return null;
  }
  return {
    tx: x0 + a * dx0,
    ty: y0 + a * dy0,
    s: retracted0 ? 0 : 1 / a,
    u: retracted1 ? 0 : 1 / b,
  };
}

// The equal handle length that encloses the same area as the lengths s and u.
// (Area under the cubic is proportional to 2s + 2u - su.)
export function balancedLength(s, u) {
  if (s === u) {
    return s;
  }
  const k = 4 - (2 * s + 2 * u - s * u);
  return k >= 0 ? 2 - Math.sqrt(k) : (s + u) / 2;
}

// Horizontal and vertical handles stay exactly so, even on fractional nodes
const lerpRounded = (a, b, t) => (a === b ? a : Math.round(a + t * (b - a)));

export function fitSegment(segment, { tx, ty }, t) {
  const [x0, y0, , , , , x1, y1] = segment;
  return [
    x0,
    y0,
    lerpRounded(x0, tx, t),
    lerpRounded(y0, ty, t),
    lerpRounded(x1, tx, t),
    lerpRounded(y1, ty, t),
    x1,
    y1,
  ];
}

export function getLevels(min, max) {
  return Array.from(
    { length: NUM_LEVELS },
    (_, i) => (min + ((max - min) * i) / (NUM_LEVELS - 1)) / 100,
  );
}

const isSame = (a, b) => a.every((value, i) => value === b[i]);

// Coordinates are rounded to whole units. Measuring a rounded curve again gives
// a slightly different direction and length, so repeated clicks would make
// diagonal handles drift. We remember the exact values of each curve we made.
const exactValues = new Map();

function remember(segment, measure) {
  if (exactValues.size > 5000) {
    exactValues.clear();
  }
  exactValues.set(segment.join(), measure);
}

// The index of the level this curve is at, or -1 if it is somewhere in between
export function findLevel(segment, levels) {
  const { t } = inspectSegment(segment);
  const distances = levels.map((level) => Math.abs(level - t));
  const nearest = distances.indexOf(Math.min(...distances));
  return computeCommand(segment, { level: nearest }, levels) ? -1 : nearest;
}

export function inspectSegment(segment) {
  const known = exactValues.get(segment.join());
  if (known) {
    return known;
  }
  const measure = measureSegment(segment);
  return measure && { ...measure, t: balancedLength(measure.s, measure.u) };
}

// `command` is { level }, { step: 1 | -1 } or { balance: true }.
// Returns the new segment, or null if nothing changes.
export function applyCommand(segment, command, levels) {
  const outcome = computeCommand(segment, command, levels);
  if (!outcome) {
    return null;
  }
  remember(outcome.result, outcome.measure);
  return outcome.result;
}

export function computeCommand(segment, command, levels) {
  const measure = inspectSegment(segment);
  if (!measure) {
    return null;
  }
  let candidates;
  if (command.balance) {
    if (measure.s === measure.u) {
      return null;
    }
    candidates = [measure.t];
  } else if (command.step) {
    candidates =
      command.step > 0
        ? levels.filter((level) => level > measure.t + 1e-6)
        : levels.filter((level) => level < measure.t - 1e-6).reverse();
  } else {
    candidates = [levels[command.level]];
  }
  // On tiny curves two levels can round to the same points: keep stepping until
  // something really moves.
  for (const t of candidates) {
    const result = fitSegment(segment, measure, t);
    if (!isSame(result, segment)) {
      return {
        result,
        measure: { tx: measure.tx, ty: measure.ty, s: t, u: t, t },
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

// A curve is selected if one of its handles is, or both of its nodes are.
export function getSelectedSegments(path, selection) {
  const points = new Set();
  for (const item of selection || []) {
    const [type, index] = item.split("/");
    if (type === "point") {
      points.add(Number(index));
    }
  }
  const segments = [];
  if (!points.size) {
    return segments;
  }
  for (let contour = 0; contour < path.numContours; contour++) {
    for (const { type, pointIndices } of path.iterContourSegmentPointIndices(
      contour,
    )) {
      if (type !== "cubic" || pointIndices.length !== 4) {
        continue;
      }
      const [n0, h0, h1, n1] = pointIndices;
      if (
        points.has(h0) ||
        points.has(h1) ||
        (n0 !== n1 && points.has(n0) && points.has(n1))
      ) {
        segments.push({
          pointIndices,
          coordinates: pointIndices.flatMap((i) => path.getPointPosition(i)),
        });
      }
    }
  }
  return segments;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const isPercentage = (value) =>
  Number.isFinite(value) && value >= 1 && value <= 100;

function loadSettings() {
  try {
    const { min, max } = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (isPercentage(min) && isPercentage(max) && min < max) {
      return { min, max };
    }
  } catch (e) {
    // Nothing stored yet, or not readable
  }
  return { ...DEFAULTS };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    // The values still work for this session
  }
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

const STYLES = `
  :host { display: block; height: 100%; overflow: hidden auto; }
  * { box-sizing: border-box; }
  .panel { padding: 1em; display: grid; gap: 0.9em; }
  h2 { margin: 0; font-size: 1em; font-weight: bold; }
  button, input { font: inherit; color: inherit; }
  button { border: none; background: none; padding: 0; cursor: pointer; }
  button:disabled { cursor: default; opacity: 0.35; }
  button:focus-visible, input:focus-visible {
    outline: 2px solid var(--fontra-red-color, #f11759);
    outline-offset: 1px;
  }

  .levels { display: grid; grid-template-columns: repeat(${NUM_LEVELS}, 1fr); }
  .level { height: 1.9em; display: grid; place-items: center; border-radius: 0.4em; }
  .level::before {
    content: "";
    width: 0.95em;
    height: 0.95em;
    border: 1.5px solid currentColor;
    border-radius: 50%;
  }
  .level:not(:disabled):hover { background: var(--text-input-background-color); }
  .level.current::before { background: currentColor; }
  .level.partial::before {
    background: linear-gradient(90deg, currentColor 50%, transparent 50%);
  }

  /* From the centre of the first circle to the centre of the last one */
  .track {
    position: relative;
    height: 0.55em;
    margin: -0.7em calc(50% / ${NUM_LEVELS}) 0;
  }
  .marker {
    position: absolute;
    border: 0.3em solid transparent;
    border-top-width: 0;
    border-bottom: 0.5em solid currentColor;
    transform: translateX(-50%);
    opacity: 0.55;
  }

  .row { display: flex; align-items: end; justify-content: space-between; gap: 0.4em; }
  label { display: grid; gap: 0.25em; font-size: 0.85em; }
  label:last-child { text-align: right; }
  input {
    width: 3.6em;
    height: 2.04em;
    padding: 0.3em 0.4em;
    font-size: 1.15em;
    text-align: center;
    border: none;
    border-radius: 0.3em;
    background: var(--text-input-background-color);
    color: var(--text-input-foreground-color);
    appearance: textfield;
    -moz-appearance: textfield;
  }
  input::-webkit-inner-spin-button { appearance: none; }
  input.invalid { box-shadow: inset 0 0 0 1.5px var(--fontra-red-color, #f11759); }

  .stepper { display: flex; gap: 0.25em; }
  .stepper button, .balance {
    height: 1.9em;
    border-radius: 0.3em;
    background: var(--text-input-background-color);
  }
  .stepper button { width: 2.1em; font-size: 1.05em; }
  .stepper button:not(:disabled):hover, .balance:not(:disabled):hover {
    box-shadow: inset 0 0 0 1px currentColor;
  }
  .status { min-height: 2.6em; line-height: 1.3; opacity: 0.75; font-size: 0.9em; }
`;

function element(tag, properties = {}, children = []) {
  const { className, ...attributes } = properties;
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith("on")) {
      node.addEventListener(key.slice(2), value);
    } else {
      node.setAttribute(key, value);
    }
  }
  node.append(...children);
  return node;
}

const formatPercentage = (t) => `${Math.round(t * 100)}%`;
const countCurves = (n) => `${n} ${n === 1 ? "curve" : "curves"}`;

function formatRange(values) {
  const low = formatPercentage(Math.min(...values));
  const high = formatPercentage(Math.max(...values));
  return low === high ? low : `${low} to ${high}`;
}

function definePanelClass() {
  return class FitCurvePanel extends HTMLElement {
    identifier = "fit-curve";
    name = "Fit Curve";

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }

    setup(editorController, pluginPath) {
      this.iconPath = `${pluginPath}/icon.svg`;
      this.sceneController = editorController.sceneController;
      this.settings = loadSettings();
      this.pending = Promise.resolve();
      this.buildUI();

      const scheduleUpdate = () => {
        if (!this.updateScheduled) {
          this.updateScheduled = true;
          requestAnimationFrame(() => {
            this.updateScheduled = false;
            this.update();
          });
        }
      };
      // "positionedLines" changes whenever the glyph itself changes
      this.sceneController.sceneSettingsController.addKeyListener(
        ["selection", "selectedGlyph", "positionedLines"],
        scheduleUpdate,
      );
      this.update();
    }

    // Called by Fontra when the sidebar tab is opened or closed
    async toggle(on, focus) {
      if (on) {
        this.update();
      }
    }

    get levels() {
      return getLevels(this.settings.min, this.settings.max);
    }

    buildUI() {
      const makeButton = (properties, command, children) => {
        const button = element(
          "button",
          { type: "button", onclick: () => this.run(command), ...properties },
          children,
        );
        // Leave the keyboard focus in the canvas, so its shortcuts keep working
        button.addEventListener("mousedown", (event) => event.preventDefault());
        return button;
      };
      const makeField = (key, label) => {
        const input = element("input", {
          type: "number",
          min: 1,
          max: 100,
          step: 1,
          oninput: () => this.readFields(),
          onblur: () => this.writeFields(),
          onkeydown: (event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              input.blur();
            }
          },
        });
        return [input, element("label", {}, [label, input])];
      };

      this.levelButtons = Array.from({ length: NUM_LEVELS }, (_, level) =>
        makeButton({ className: "level" }, { level }),
      );
      this.minusButton = makeButton(
        { title: "Previous level", "aria-label": "Previous level" },
        { step: -1 },
        ["−"],
      );
      this.plusButton = makeButton(
        { title: "Next level", "aria-label": "Next level" },
        { step: 1 },
        ["+"],
      );
      this.balanceButton = makeButton(
        {
          className: "balance",
          title:
            "Make both handles equal and keep the curve as full as it is now",
        },
        { balance: true },
        ["Balance handles"],
      );
      let minLabel, maxLabel;
      [this.minField, minLabel] = makeField("min", "Min %");
      [this.maxField, maxLabel] = makeField("max", "Max %");
      this.track = element("div", {
        className: "track",
        "aria-hidden": "true",
      });
      this.status = element("div", { className: "status", role: "status" });

      this.shadowRoot.append(
        element("style", {}, [STYLES]),
        element("div", { className: "panel" }, [
          element("h2", {}, ["Fit Curve"]),
          element(
            "div",
            { className: "levels", role: "group", "aria-label": "Level" },
            [...this.levelButtons],
          ),
          this.track,
          element("div", { className: "row" }, [
            minLabel,
            element("div", { className: "stepper" }, [
              this.minusButton,
              this.plusButton,
            ]),
            maxLabel,
          ]),
          this.balanceButton,
          this.status,
        ]),
      );
      this.writeFields();
    }

    readFields() {
      const min = this.minField.valueAsNumber;
      const max = this.maxField.valueAsNumber;
      const minOk = isPercentage(min);
      const maxOk = isPercentage(max);
      const ordered = !(minOk && maxOk) || min < max;
      this.minField.classList.toggle("invalid", !minOk || !ordered);
      this.maxField.classList.toggle("invalid", !maxOk || !ordered);
      if (minOk && maxOk && ordered) {
        this.settings = { min, max };
        saveSettings(this.settings);
        this.update();
      }
    }

    // Show the values in use, which drops anything invalid that was typed
    writeFields() {
      for (const key of ["min", "max"]) {
        const field = this[`${key}Field`];
        // Moving from one field to the other: don't undo a half finished change
        if (this.shadowRoot.activeElement !== field) {
          field.value = this.settings[key];
          field.classList.remove("invalid");
        }
      }
    }

    update() {
      const glyph =
        this.sceneController.sceneModel.getSelectedPositionedGlyph()?.glyph;
      const path = glyph?.instance?.path;
      const all = path
        ? getSelectedSegments(path, this.sceneController.selection)
        : [];
      const usable = all
        .map(({ coordinates }) => ({
          coordinates,
          ...inspectSegment(coordinates),
        }))
        .filter(({ t }) => t !== undefined);
      const levels = this.levels;
      const canApply = (command) =>
        usable.some(
          ({ coordinates }) => !!computeCommand(coordinates, command, levels),
        );

      const usedLevels = usable.map(({ coordinates }) =>
        findLevel(coordinates, levels),
      );

      for (const [level, button] of this.levelButtons.entries()) {
        const matches = usedLevels.filter((used) => used === level).length;
        const label = formatPercentage(levels[level]);
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute(
          "aria-pressed",
          matches ? (matches === usable.length ? "true" : "mixed") : "false",
        );
        button.classList.toggle(
          "current",
          !!matches && matches === usable.length,
        );
        button.classList.toggle(
          "partial",
          !!matches && matches < usable.length,
        );
        button.disabled = !usable.length;
      }
      this.minusButton.disabled = !canApply({ step: -1 });
      this.plusButton.disabled = !canApply({ step: 1 });
      this.balanceButton.disabled = !canApply({ balance: true });

      const low = levels[0];
      const high = levels.at(-1);
      const positions = new Set(
        usable.map(({ t }) =>
          Math.round(100 * Math.min(1, Math.max(0, (t - low) / (high - low)))),
        ),
      );
      this.track.replaceChildren(
        ...[...positions].map((position) =>
          element("div", { className: "marker", style: `left: ${position}%` }),
        ),
      );

      this.status.textContent = describeSelection(all.length, usable);
    }

    run(command) {
      // One edit at a time, so that quick clicks each build on the previous one
      this.pending = this.pending
        .then(() => this.edit(command))
        .catch((error) => console.error("Fit Curve:", error));
      return this.pending;
    }

    async edit(command) {
      const levels = this.levels;
      const selection = this.sceneController.selection;
      await this.sceneController.editLayersAndRecordChanges((layerGlyphs) => {
        for (const { path } of Object.values(layerGlyphs)) {
          for (const { pointIndices, coordinates } of getSelectedSegments(
            path,
            selection,
          )) {
            const result = applyCommand(coordinates, command, levels);
            if (result) {
              path.setPointPosition(pointIndices[1], result[2], result[3]);
              path.setPointPosition(pointIndices[2], result[4], result[5]);
            }
          }
        }
        return command.balance ? "balance handles" : "fit curve";
      }, this);
    }
  };
}

function describeSelection(total, usable) {
  if (!total) {
    return "Select one or more curves.";
  }
  const parts = [];
  const [first, second] = [usable[0]?.s, usable[0]?.u].map(formatPercentage);
  if (usable.length === 1 && first !== second) {
    parts.push(`1 curve, handles at ${first} and ${second}.`);
  } else if (usable.length) {
    parts.push(
      `${countCurves(usable.length)} at ${formatRange(usable.map(({ t }) => t))}.`,
    );
  }
  const skipped = total - usable.length;
  if (skipped) {
    parts.push(`${countCurves(skipped)} skipped: the handles don’t meet.`);
  }
  return parts.join(" ");
}

// Ctrl+Alt+1 to 8 (Ctrl+Option on a Mac), the same keys as in Glyphs
function installShortcuts(panel) {
  window.addEventListener("keydown", (event) => {
    const match = /^Digit([1-8])$/.exec(event.code);
    if (
      !match ||
      !event.ctrlKey ||
      !event.altKey ||
      event.shiftKey ||
      event.metaKey ||
      event.getModifierState("AltGraph") || // typing { or [ on a German keyboard
      event
        .composedPath()
        .some(
          (node) =>
            node.isContentEditable || /^(INPUT|TEXTAREA)$/.test(node.tagName),
        )
    ) {
      return;
    }
    event.preventDefault();
    panel.run({ level: Number(match[1]) - 1 });
  });
}

export function start(editorController, pluginPath) {
  if (!customElements.get("fit-curve-panel")) {
    customElements.define("fit-curve-panel", definePanelClass());
  }
  const panel = document.createElement("fit-curve-panel");
  panel.setup(editorController, pluginPath);
  editorController.addSidebarPanel(panel, "right");

  // Fontra 2026.10 and older ignore the panel name and show a raw key instead
  const tab = document.querySelector(
    '.sidebar-tab[data-sidebar-name="fit-curve"]',
  );
  tab?.setAttribute("title", panel.name);

  installShortcuts(panel);
}
