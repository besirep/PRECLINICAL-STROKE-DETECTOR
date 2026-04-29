export interface TelemetryData {
  timestamp: string;
  heart_rate: number;
  z_axis: number;
  temperature: number;
}

export interface EvaluationResult {
  stroke_probability: number;
  intervention_required: boolean;
  ems_dispatch_report: string;
  is_benign_anomaly: boolean;
}

export interface AppState {
  latestTelemetry: TelemetryData | null;
  activeAlert: EvaluationResult | null;
  history: TelemetryData[];
}
