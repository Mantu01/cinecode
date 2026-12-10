---
id: reference-api-dataviz
title: cinecode/dataviz
description: API exports for cinecode/dataviz.
kind: reference
contract:
  type: api
  target: ./dataviz
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/dataviz`

Import from `cinecode/dataviz` (22 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `BarChartLayout` | interface | `BarChartLayout` |
| `ChartDataPoint` | interface | `ChartDataPoint` |
| `ChartLayout` | type | `ChartLayout` |
| `ChartLayoutOptions` | interface | `ChartLayoutOptions` |
| `ChartRenderOptions` | interface | `ChartRenderOptions` |
| `ChartTick` | interface | `ChartTick` |
| `defaultPalette` | function | `(): readonly string[]` |
| `drawBarChart` | function | `(ctx: SKRSContext2D, layout: BarChartLayout, options?: Ch...` |
| `drawChart` | function | `(ctx: SKRSContext2D, layout: ChartLayout, options?: Chart...` |
| `drawLineChart` | function | `(ctx: SKRSContext2D, layout: LineChartLayout, options?: C...` |
| `drawNoData` | function | `(ctx: SKRSContext2D, width: number, height: number): void` |
| `drawScatterPlot` | function | `(ctx: SKRSContext2D, layout: ScatterPlotLayout, options?:...` |
| `getColor` | function | `(index: number, customColors?: readonly string[]): string` |
| `interpolateChartData` | function | `(layout: ChartLayout, progress: number): ChartLayout` |
| `layoutBarChart` | function | `(data: readonly ChartDataPoint[], width: number, height: ...` |
| `layoutChart` | function | `(data: readonly number[] \| ReadonlyArray<{ label: string;...` |
| `layoutLineChart` | function | `(data: readonly ChartDataPoint[], width: number, height: ...` |
| `layoutScatterPlot` | function | `(data: readonly ChartDataPoint[], width: number, height: ...` |
| `LineChartLayout` | interface | `LineChartLayout` |
| `niceTicks` | function | `(min: number, max: number, targetCount?: number): readonl...` |
| `normalizeChartData` | function | `(data: readonly number[] \| ReadonlyArray<{ label: string;...` |
| `ScatterPlotLayout` | interface | `ScatterPlotLayout` |
<!-- GENERATED:END -->
