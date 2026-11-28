import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, passOnSignIn } from "./App.tsx";

// In the sign-in window, the page only passes the server's answer on.
if (!passOnSignIn()) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
