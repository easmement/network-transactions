import { TestBed } from '@angular/core/testing';
import { Chart, ChartConfiguration, TooltipItem } from 'chart.js/auto';

import { FakeMediaQuery, SERIES, fakeChartFactory, stubMatchMedia } from '../../testing/test-helpers';
import {
  CHART_FACTORY,
  ChartColors,
  RequestsChart,
  buildChartConfig,
  crosshairPlugin,
  readChartColors,
} from './requests-chart';

const COLORS: ChartColors = {
  series: '#2a78d6',
  grid: '#e6e5e0',
  textPrimary: '#0b0b0b',
  textSecondary: '#52514e',
  textMuted: '#8a8984',
  surface: '#fcfcfb',
};

describe('readChartColors', () => {
  it('reads the theme custom properties from the given element', () => {
    const el = document.createElement('div');
    el.style.setProperty('--series-1', ' #123456 ');
    el.style.setProperty('--grid', '#eeeeee');
    document.body.appendChild(el);

    const colors = readChartColors(el);
    expect(colors.series).toBe('#123456');
    expect(colors.grid).toBe('#eeeeee');
    el.remove();
  });

  it('defaults to the document root', () => {
    document.documentElement.style.setProperty('--text-muted', '#999999');
    expect(readChartColors().textMuted).toBe('#999999');
    document.documentElement.style.removeProperty('--text-muted');
  });
});

describe('crosshairPlugin', () => {
  function fakeChart(active: { element: { x: number } }[] | undefined) {
    const ctx = {
      save: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      restore: vi.fn(),
      lineWidth: 0,
      strokeStyle: '',
    };
    const chart = {
      ctx,
      chartArea: { top: 5, bottom: 300 },
      tooltip: active === undefined ? undefined : { getActiveElements: () => active },
    };
    return { chart, ctx };
  }

  const draw = (chart: unknown) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (crosshairPlugin('#888').afterDatasetsDraw as any)(chart, {}, {});

  it('draws a vertical line at the hovered point', () => {
    const { chart, ctx } = fakeChart([{ element: { x: 42 } }]);
    draw(chart);
    expect(ctx.moveTo).toHaveBeenCalledWith(42, 5);
    expect(ctx.lineTo).toHaveBeenCalledWith(42, 300);
    expect(ctx.strokeStyle).toBe('#888');
    expect(ctx.restore).toHaveBeenCalled();
  });

  it('draws nothing without an active tooltip', () => {
    const empty = fakeChart([]);
    draw(empty.chart);
    expect(empty.ctx.save).not.toHaveBeenCalled();

    const none = fakeChart(undefined);
    draw(none.chart);
    expect(none.ctx.save).not.toHaveBeenCalled();
  });
});

describe('buildChartConfig', () => {
  const config = buildChartConfig(SERIES, COLORS);

  it('maps the hourly rows to labels and one data series', () => {
    expect(config.data.labels).toEqual(SERIES.map((r) => r.hour));
    expect(config.data.datasets).toHaveLength(1);
    expect(config.data.datasets[0].data).toEqual([40, 120, 90]);
    expect(config.data.datasets[0].borderColor).toBe(COLORS.series);
    expect(config.options?.plugins?.legend?.display).toBe(false);
    expect(config.plugins?.[0].id).toBe('crosshair');
  });

  it('formats tooltip titles and labels', () => {
    const callbacks = config.options!.plugins!.tooltip!.callbacks!;
    const item = { label: SERIES[1].hour, formattedValue: '120' } as TooltipItem<'line'>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cb = callbacks as any;
    expect(cb.title([item])).toMatch(/Nov/);
    expect(cb.label(item)).toBe('120 requests');
  });

  it('formats x-axis ticks from the category labels', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tick = (config.options!.scales!['x'] as any).ticks.callback;
    const scale = { getLabelForValue: (v: number) => SERIES[v].hour };
    expect(tick.call(scale, 2)).toMatch(/Nov/);
  });
});

describe('CHART_FACTORY default', () => {
  it('creates a Chart.js line chart', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom: no 2d context
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const create = TestBed.inject(CHART_FACTORY);
    const chart = create(document.createElement('canvas'), buildChartConfig(SERIES, COLORS) as ChartConfiguration<'line'>);
    expect(chart).toBeInstanceOf(Chart);
    vi.restoreAllMocks();
  });
});

describe('RequestsChart', () => {
  let media: FakeMediaQuery;
  let fake: ReturnType<typeof fakeChartFactory>;

  beforeEach(() => {
    media = stubMatchMedia();
    fake = fakeChartFactory();
    TestBed.configureTestingModule({
      imports: [RequestsChart],
      providers: [{ provide: CHART_FACTORY, useValue: fake.factory }],
    });
  });

  async function create() {
    const fixture = TestBed.createComponent(RequestsChart);
    fixture.componentRef.setInput('data', SERIES);
    await fixture.whenStable();
    return fixture;
  }

  it('creates the chart on the canvas once the view is ready', async () => {
    const fixture = await create();
    expect(fake.charts).toHaveLength(1);
    expect(fake.charts[0].data.datasets[0].data).toEqual([40, 120, 90]);
    expect((fixture.nativeElement as HTMLElement).querySelector('canvas[role="img"]')).not.toBeNull();
  });

  it('updates the existing chart when the data changes', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('data', [{ hour: '2026-11-29T10:00:00', count: 7 }]);
    await fixture.whenStable();

    expect(fake.charts).toHaveLength(1);
    expect(fake.charts[0].data.labels).toEqual(['2026-11-29T10:00:00']);
    expect(fake.charts[0].data.datasets[0].data).toEqual([7]);
    expect(fake.charts[0].update).toHaveBeenCalled();
  });

  it('rebuilds the chart when the OS color scheme changes', async () => {
    await create();
    media.fire();
    expect(fake.charts).toHaveLength(2);
    expect(fake.charts[0].destroy).toHaveBeenCalled();
  });

  it('cleans up on destroy', async () => {
    const fixture = await create();
    fixture.destroy();
    expect(media.listeners).toHaveLength(0);
    expect(fake.charts[0].destroy).toHaveBeenCalled();
  });
});
