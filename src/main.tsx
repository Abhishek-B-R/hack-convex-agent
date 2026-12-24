import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { initMonitoring } from "./lib/monitoring";
import "./styles.css";

void initMonitoring();

const root = createRoot(document.getElementById("root")!);
const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;

if (convexUrl === undefined || convexUrl.trim() === "") {
  root.render(
    <StrictMode>
      <main className="fatal" role="alert">
        <h1>Fineprint is not configured</h1>
        <p>
          This build has no Convex deployment address. Set <code>VITE_CONVEX_URL</code> and build again. See the README for
          the steps.
        </p>
      </main>
    </StrictMode>,
  );
} else {
  const convex = new ConvexReactClient(convexUrl);
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <ConvexProvider client={convex}>
          <App convexUrl={convexUrl} />
        </ConvexProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
