export interface Point {
  x: number;
  y: number;
}

export type Shape = Circle;

export interface Circle {
  kind: "circle";
  center: Point;
  radius: number;
}

export enum Unit {
  Pixel = "px",
  Point = "pt",
}
