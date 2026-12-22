import { TermTooltip } from './TermTooltip';
import { GLOSSARY } from '../data/glossary';

export const METRIC_DEFS = GLOSSARY;

export function MetricTooltip({ metricKey, termKey, definition, meaning, formula, children, className }) {
  return (
    <TermTooltip
      termKey={termKey || metricKey}
      meaning={meaning || definition}
      formula={formula}
      className={className}
    >
      {children}
    </TermTooltip>
  );
}
