import { Component, type ReactNode } from "react";
import { useGT } from "gt-react";

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    if (this.state.error) return <CircuitViewError error={this.state.error} />;
    return this.props.children;
  }
}

function CircuitViewError(props: { error: Error }) {
  const gt = useGT();
  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-sm font-medium">
        {gt("The circuit viewer could not render this design.")}
      </p>
      <p className="max-w-md font-mono text-xs text-muted-foreground">{props.error.message}</p>
    </div>
  );
}

export function CircuitViewBoundary(props: { children: ReactNode }) {
  return <Boundary>{props.children}</Boundary>;
}
