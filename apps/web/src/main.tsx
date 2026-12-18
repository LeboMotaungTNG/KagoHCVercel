import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import "./assets/scss/theme.scss";
import App from "./App";
import { initLanguage } from "./shared/i18n";

const rootElement = document.getElementById("root");

// Start the chosen language before the first screen is drawn, so it doesn't flash English.
if (rootElement) initLanguage().finally(() => {
  const root = ReactDOM.createRoot(rootElement as HTMLElement);

  root.render(
    <React.StrictMode>
      <HelmetProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </HelmetProvider>
    </React.StrictMode>
  );
});
