import { ChromaFlow, FlutedGlass, Shader, Swirl } from "shaders/react";

/** Hero backdrop from the shader reference: ambient swirl, cursor chroma, and fluted glass. */
export function GlassBackground() {
  return (
    <Shader className="h-full w-full" disableTelemetry>
      <Swirl
        blend={50}
        detail={1.7}
        stops={[
          { color: "#e6efff", position: 0 },
          { color: "#a9c9ff", position: 1 },
        ]}
      />
      <ChromaFlow
        baseColor="#2563eb"
        downColor="#1e40af"
        leftColor="#60a5fa"
        rightColor="#3b82f6"
        upColor="#1d4ed8"
      />
      <FlutedGlass
        aberration={0.25}
        angle={30}
        frequency={8}
        highlightColor="#ffffff"
        refraction={4}
        softness={0.5}
      />
    </Shader>
  );
}
