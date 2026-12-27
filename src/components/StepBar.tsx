import type { Step } from '../types';

interface StepBarProps {
  step: Step;
  onStep: (step: Step) => void;
}

export function StepBar({ step, onStep }: StepBarProps) {
  return (
    <nav className="stepbar" aria-label="שלבי השיר">
      <button
        type="button"
        className={`step${step === 1 ? ' active' : ''}${step > 1 ? ' done' : ''}`}
        onClick={() => onStep(1)}
        aria-current={step === 1 ? 'step' : undefined}
      >
        <span className="step-num">1</span>
        <span className="step-label">בחירת אקורדים</span>
      </button>
      <span className="step-arrow" aria-hidden="true">
        ←
      </span>
      <button
        type="button"
        className={`step${step === 2 ? ' active' : ''}`}
        onClick={() => onStep(2)}
        aria-current={step === 2 ? 'step' : undefined}
      >
        <span className="step-num">2</span>
        <span className="step-label">נגינה</span>
      </button>
    </nav>
  );
}
