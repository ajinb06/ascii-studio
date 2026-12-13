import { SystemStatus } from '../types/ascii';

interface StatusBadgeProps {
  status: SystemStatus;
  detail?: string;
}

const STATUS_LABELS: Record<SystemStatus, string> = {
  idle: 'Standby',
  loading: 'Loading',
  processing: 'Rendering',
  ready: 'Ready',
  error: 'Error',
};

export function StatusBadge({ status, detail }: StatusBadgeProps) {
  return (
    <div
      className={`status-badge is-${status}`}
      role="status"
      aria-live="polite"
      title={detail ?? STATUS_LABELS[status]}
    >
      <span className="status-led" aria-hidden="true" />
      <span>{detail ?? STATUS_LABELS[status]}</span>
    </div>
  );
}
