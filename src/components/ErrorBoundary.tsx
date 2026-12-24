import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../lib/monitoring";

type Props = { children: ReactNode };
type State = { failed: boolean };

/** Last line of defence: reports the error and offers a reload instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, { boundary: "app", componentStack: (info.componentStack ?? "").slice(0, 500) });
  }

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <main className="fatal" role="alert">
        <h1>Something went wrong</h1>
        <p>The page hit an unexpected error. Your watches are safe on the server.</p>
        <button type="button" className="button primary" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </main>
    );
  }
}
