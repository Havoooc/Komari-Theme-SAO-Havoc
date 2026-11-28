/** Thin browser entrypoint wiring the single SAO store to card decorators, heatmap view, and Plan A dashboard chrome. */

import { renderCardDecorators } from "./sao-card-decorators.js";
import { createDashboardView } from "./sao-dashboard-view.js";
import { createHeatmapView } from "./sao-heatmap-view.js";
import { createSaoStore } from "./sao-store.js";

function bootstrap() {
  const store = createSaoStore();
  const heatmapView = createHeatmapView();
  const dashboardView = createDashboardView();

  const renderAll = (state) => {
    renderCardDecorators(state.routeData, document);
    heatmapView.mountIfNeeded();
    dashboardView.render(state, heatmapView.getSummary());
  };

  store.subscribeData((state) => {
    heatmapView.applyRemoteState({
      trafficDays: state.trafficDays,
      backup: state.backupData,
    });
    renderAll(state);
  });

  store.subscribeDom(renderAll);
  store.start();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
}
