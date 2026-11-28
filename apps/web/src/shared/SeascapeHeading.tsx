import type { ReactNode } from "react";
import "./seascape.css";

type SeascapeHeadingProps = {
  scene: "harbor" | "lighthouse" | "swell";
  title: string;
  children?: ReactNode;
};

export function SeascapeHeading({ scene, title, children }: SeascapeHeadingProps) {
  return (
    <div className="seascape-heading" data-scene={scene}>
      <h1>{title}</h1>
      {children}
    </div>
  );
}
