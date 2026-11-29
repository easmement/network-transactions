import {
  AfterViewInit,
  Component,
  ElementRef,
  InjectionToken,
  OnDestroy,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Chart, ChartConfiguration, Plugin } from 'chart.js/auto';

import { HourlyCount } from '../models';
import { formatHour } from '../format';

/** Creates the Chart.js instance. Injectable so tests (jsdom has no canvas) can provide a fake. */
export type ChartFactory = (canvas: HTMLCanvasElement, config: ChartConfiguration<'line'>) => Chart<'line'>;

export const CHART_FACTORY = new InjectionToken<ChartFactory>('CHART_FACTORY', {
  providedIn: 'root',
  factory: () => (canvas, config) => new Chart(canvas, config),
});

/** Theme colors read from the CSS custom properties in styles.css. */
export interface ChartColors {
  series: string;
  grid: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  surface: string;
}

export function readChartColors(root: Element = document.documentElement): ChartColors {
  const css = getComputedStyle(root);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    series: v('--series-1'),
    grid: v('--grid'),
    textPrimary: v('--text-primary'),
    textSecondary: v('--text-secondary'),
    textMuted: v('--text-muted'),
    surface: v('--surface-1'),
  };
}

/** Vertical hairline at the hovered X (Chart.js tooltip already snaps to the nearest hour). */
export function crosshairPlugin(color: string): Plugin<'line'> {
  return {
    id: 'crosshair',
    afterDatasetsDraw(chart) {
      const active = chart.tooltip?.getActiveElements();
      if (!active?.length) return;
      const x = active[0].element.x;
      const { top, bottom } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.restore();
    },
  };
}

/** Single-series line chart config for requests per hour. */
export function buildChartConfig(rows: HourlyCount[], colors: ChartColors): ChartConfiguration<'line'> {
  return {
    type: 'line',
    data: {
      labels: rows.map((r) => r.hour),
      datasets: [
        {
          label: 'Requests',
          data: rows.map((r) => r.count),
          borderColor: colors.series,
          backgroundColor: colors.series,
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 0,
          pointHoverRadius: 5,
          pointHoverBorderWidth: 2,
          pointHoverBorderColor: colors.surface,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }, // single series: the card title names it
        tooltip: {
          backgroundColor: colors.surface,
          borderColor: colors.grid,
          borderWidth: 1,
          titleColor: colors.textSecondary,
          bodyColor: colors.textPrimary,
          bodyFont: { weight: 'bold' },
          displayColors: false,
          padding: 10,
          callbacks: {
            title: (items) => formatHour(String(items[0].label)),
            label: (item) => `${item.formattedValue} requests`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: colors.grid },
          ticks: {
            color: colors.textSecondary,
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 8,
            callback: function (value) {
              return formatHour(String(this.getLabelForValue(Number(value))));
            },
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: colors.grid },
          border: { display: false },
          ticks: { color: colors.textSecondary, precision: 0 },
          title: { display: true, text: 'Requests / hour', color: colors.textSecondary },
        },
      },
    },
    plugins: [crosshairPlugin(colors.textMuted)],
  };
}

/** Single-series time-series line: requests per hour. Rebuilt when the OS light/dark theme changes. */
@Component({
  selector: 'app-requests-chart',
  template: `<div class="chart-box"><canvas #canvas aria-label="Requests per hour line chart" role="img"></canvas></div>`,
  styles: `.chart-box { position: relative; height: 320px; }`,
})
export class RequestsChart implements AfterViewInit, OnDestroy {
  readonly data = input.required<HourlyCount[]>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly createChart = inject(CHART_FACTORY);
  private chart?: Chart<'line'>;
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly onTheme = () => this.rebuild();

  constructor() {
    effect(() => {
      const rows = this.data();
      if (!this.chart) return;
      this.chart.data.labels = rows.map((r) => r.hour);
      this.chart.data.datasets[0].data = rows.map((r) => r.count);
      this.chart.update();
    });
  }

  ngAfterViewInit(): void {
    this.rebuild();
    this.media.addEventListener('change', this.onTheme);
  }

  ngOnDestroy(): void {
    this.media.removeEventListener('change', this.onTheme);
    this.chart?.destroy();
  }

  private rebuild(): void {
    this.chart?.destroy();
    this.chart = this.createChart(this.canvas().nativeElement, buildChartConfig(this.data(), readChartColors()));
  }
}
