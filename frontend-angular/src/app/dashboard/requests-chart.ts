import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';
import { Chart, ChartConfiguration, Plugin } from 'chart.js/auto';

import { HourlyCount } from '../models';
import { formatHour } from '../format';

/** Reads a CSS custom property so the chart follows the light/dark theme tokens. */
function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Vertical hairline at the hovered X (Chart.js tooltip already snaps to the nearest hour). */
const crosshair: Plugin<'line'> = {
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
    ctx.strokeStyle = cssVar('--text-muted');
    ctx.stroke();
    ctx.restore();
  },
};

/** Single-series time-series line: requests per hour. */
@Component({
  selector: 'app-requests-chart',
  template: `<div class="chart-box"><canvas #canvas aria-label="Requests per hour line chart" role="img"></canvas></div>`,
  styles: `.chart-box { position: relative; height: 320px; }`,
})
export class RequestsChart implements AfterViewInit, OnDestroy {
  readonly data = input.required<HourlyCount[]>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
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
    const rows = this.data();
    const series = cssVar('--series-1');
    const grid = cssVar('--grid');
    const muted = cssVar('--text-secondary');
    const surface = cssVar('--surface-1');

    const config: ChartConfiguration<'line'> = {
      type: 'line',
      data: {
        labels: rows.map((r) => r.hour),
        datasets: [
          {
            label: 'Requests',
            data: rows.map((r) => r.count),
            borderColor: series,
            backgroundColor: series,
            borderWidth: 2,
            tension: 0.25,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBorderWidth: 2,
            pointHoverBorderColor: surface,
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
            backgroundColor: surface,
            borderColor: grid,
            borderWidth: 1,
            titleColor: muted,
            bodyColor: cssVar('--text-primary'),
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
            border: { color: grid },
            ticks: {
              color: muted,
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
            grid: { color: grid },
            border: { display: false },
            ticks: { color: muted, precision: 0 },
            title: { display: true, text: 'Requests / hour', color: muted },
          },
        },
      },
      plugins: [crosshair],
    };
    this.chart = new Chart(this.canvas().nativeElement, config);
  }
}
