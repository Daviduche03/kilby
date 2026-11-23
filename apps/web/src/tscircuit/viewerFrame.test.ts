import { describe, expect, it } from "vite-plus/test";

import { viewerFrame } from "./viewerFrame";

describe("viewerFrame", () => {
  it("takes the frame's origin away in a browser, where it would be the app's", () => {
    expect(viewerFrame({ baseUrl: "/" })).toEqual({
      src: "/tscircuit-viewer/frame.html",
      sandbox: "allow-scripts",
      targetOrigin: "*",
    });
    expect(viewerFrame({ baseUrl: "/" }).sandbox.split(" ")).not.toContain("allow-same-origin");
  });

  it("follows the app's base path", () => {
    expect(viewerFrame({ baseUrl: "/base/" }).src).toBe("/base/tscircuit-viewer/frame.html");
  });
});
