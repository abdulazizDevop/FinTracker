import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// @ts-ignore: allow importing CSS file without type declarations
import "./index.css";
import App from "./App";
import { ThemeProvider } from "./context/ThemeContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>
);
