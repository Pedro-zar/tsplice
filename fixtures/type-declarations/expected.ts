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

export class Canvas {
  private readonly shapes: Shape[] = [];

  add(shape: Shape): void {
    this.shapes.push(shape);
  }
}
