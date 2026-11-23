/**
 * How a Circuit surface frames the app's copy of RunFrame
 * (public/tscircuit-viewer/frame.html).
 */
export interface ViewerFrame {
  readonly src: string;
  readonly sandbox: string;
  /** The origin to post the project's files to. */
  readonly targetOrigin: string;
}

/**
 * The viewer runs the project's code, so it must not share the app's origin. A
 * browser has only the one origin, so the sandbox takes the frame's origin away
 * instead, at a cost: without an origin its workers get no WebGPU, which the PCB
 * view draws with.
 */
export function viewerFrame(input: { readonly baseUrl: string }): ViewerFrame {
  return {
    src: `${input.baseUrl}tscircuit-viewer/frame.html`,
    sandbox: "allow-scripts",
    // An origin of "null" cannot be named as a target. The frame's content is the app's own page.
    targetOrigin: "*",
  };
}
