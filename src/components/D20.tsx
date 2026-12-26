"use client";

import { useEffect, useRef } from "react";

type Vec = [number, number, number];
type Matrix = [Vec, Vec, Vec];

const PHI = (1 + Math.sqrt(5)) / 2;
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const normalize = (a: Vec): Vec => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};
const apply = (m: Matrix, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];

const VERTICES: Vec[] = [-1, 1].flatMap((a) => [-PHI, PHI].flatMap((b): Vec[] => [[0, a, b], [a, b, 0], [b, 0, a]])).map(normalize);

interface Face {
  corners: Vec[];
  center: Vec;
  right: Vec;
  up: Vec;
  normal: Vec;
}

const FACES: Face[] = (() => {
  const faces: Face[] = [];
  const adjacent = (a: number, b: number) => Math.hypot(...subtract(VERTICES[a], VERTICES[b])) < 1.1;
  for (let a = 0; a < 12; a += 1) for (let b = a + 1; b < 12; b += 1) for (let c = b + 1; c < 12; c += 1) {
    if (!adjacent(a, b) || !adjacent(b, c) || !adjacent(a, c)) continue;
    const corners = [VERTICES[a], VERTICES[b], VERTICES[c]];
    const center: Vec = [0, 1, 2].map((axis) => (corners[0][axis] + corners[1][axis] + corners[2][axis]) / 3) as Vec;
    const normal = normalize(center);
    const up = normalize(subtract(corners[0], center));
    faces.push({ corners, center, normal, up, right: cross(up, normal) });
  }
  return faces;
})();

/** Rotation that turns the first face, the one carrying the result, square to the viewer. */
const RESTING: Matrix = [FACES[0].right, FACES[0].up, FACES[0].normal];
const SPIN_AXIS = normalize([0.75, 0.55, 0.3]);
const LIGHT = normalize([-0.45, 0.7, 0.75]);
const SPIN_TURNS = 3.25;

function rotate(v: Vec, angle: number): Vec {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const across = cross(SPIN_AXIS, v);
  const along = dot(SPIN_AXIS, v) * (1 - cos);
  return [0, 1, 2].map((axis) => v[axis] * cos + across[axis] * sin + SPIN_AXIS[axis] * along) as Vec;
}

function faceLabel(index: number, result: number | null): string {
  if (result === null) return "?";
  if (index === 0) return String(result);
  return String(index === result - 1 ? 1 : index + 1);
}

function draw(context: CanvasRenderingContext2D, size: number, progress: number, result: number | null) {
  const eased = 1 - (1 - progress) ** 3;
  const height = Math.abs(Math.cos(progress * Math.PI * 3.5)) * (1 - progress) ** 1.6 * size * 0.3;
  const radius = size * 0.36;
  const x = size / 2 - (1 - eased) * size * 0.3;
  const y = size * 0.56 - height;
  const angle = (1 - eased) * SPIN_TURNS * Math.PI * 2;
  const ground = 1 - height / size;

  context.clearRect(0, 0, size, size);
  context.save();
  context.translate(x, size * 0.95);
  context.scale(1, 0.12);
  const shadow = context.createRadialGradient(0, 0, 0, 0, 0, radius * ground);
  shadow.addColorStop(0, `rgba(0, 0, 0, ${0.7 * ground})`);
  shadow.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.fillStyle = shadow;
  context.fillRect(-radius, -radius, radius * 2, radius * 2);
  context.restore();

  const turn = (v: Vec) => rotate(apply(RESTING, v), angle);
  context.lineJoin = "round";
  context.lineWidth = Math.max(1, size * 0.011);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `600 100px Georgia, "Times New Roman", serif`;
  // The die is convex, so skipping faces that point away is enough to hide the back.
  FACES.forEach((face, index) => {
    const normal = turn(face.normal);
    if (normal[2] <= 0.02) return;
    const corners = face.corners.map(turn);
    const light = Math.max(0, dot(normal, LIGHT));
    context.beginPath();
    corners.forEach((corner, at) => context[at ? "lineTo" : "moveTo"](x + corner[0] * radius, y - corner[1] * radius));
    context.closePath();
    context.fillStyle = `rgb(${46 + light * 122}, ${32 + light * 82}, ${20 + light * 32})`;
    context.strokeStyle = "#f0cf95";
    context.fill();
    context.stroke();

    const center = turn(face.center);
    const right = turn(face.right);
    const up = turn(face.up);
    const scale = (radius * 0.44) / 100;
    context.save();
    context.transform(right[0] * scale, -right[1] * scale, -up[0] * scale, up[1] * scale, x + center[0] * radius, y - center[1] * radius);
    context.fillStyle = `rgba(255, 244, 220, ${0.35 + normal[2] * 0.65})`;
    const label = faceLabel(index, result);
    context.fillText(label, 0, 6);
    if (label === "6" || label === "9") context.fillRect(-22, 52, 44, 7);
    context.restore();
  });
}

/** A tumbling twenty-sided die that always comes to rest on `result`; null keeps every face a question mark. */
export function D20({ result, size, duration, settled }: { result: number | null; size: number; duration: number; settled: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const density = Math.min(3, window.devicePixelRatio || 1);
    element.width = size * density;
    element.height = size * density;
    context.setTransform(density, 0, 0, density, 0, 0);
    if (settled) {
      draw(context, size, 1, result);
      return;
    }
    let frame = 0;
    let started: number | undefined;
    const tick = (time: number) => {
      started ??= time;
      const progress = Math.min(1, (time - started) / duration);
      draw(context, size, progress, result);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    draw(context, size, 0, result);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [result, size, duration, settled]);

  return <canvas ref={canvas} aria-hidden="true" style={{ width: size, height: size }} />;
}
