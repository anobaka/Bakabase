import { Button } from '@heroui/button';
import { Input } from '@heroui/input';
import { IoCheckmark } from 'react-icons/io5';
import { useId } from 'react';
import type { IconType } from 'react-icons';
import { t } from '../i18n';

export function IconButton({ label, icon: Icon, action, onPress }: {
  label: string;
  icon: IconType;
  action?: string;
  onPress: () => void;
}) {
  return (
    <Button className="bm-icon" type="button" isIconOnly aria-label={label} title={label}
      data-action={action} onPress={onPress}>
      <Icon size={17} aria-hidden />
    </Button>
  );
}

export function Toggle({ label, checked, onChange, description }: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  description?: string;
}) {
  return (
    <div className="bm-toggle-row">
      <Button className="bm-toggle" type="button" role="switch" aria-checked={checked}
        onPress={() => onChange(!checked)}>
        <span>{label}</span>
        <span aria-hidden className="bm-track"><span>{checked && <IoCheckmark size={12} />}</span></span>
      </Button>
      {description && <p className="bm-note">{description}</p>}
    </div>
  );
}

export function Segments<K extends string>({ label, options, value, onChange }: {
  label: string;
  options: [K, string][];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div role="group" aria-label={label} className="bm-segments">
      {options.map(([key, text]) => (
        <Button type="button" key={key} className="bm-segment" aria-pressed={key === value}
          onPress={() => onChange(key)}>{text}</Button>
      ))}
    </div>
  );
}

export function SaveField({ label, value, onChange, onSave, error, busy, numeric, action }: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  onSave: () => void;
  error?: string;
  busy?: boolean;
  numeric?: boolean;
  action?: string;
}) {
  const id = useId();
  return (
    <form className="bm-save" noValidate onSubmit={event => {
      event.preventDefault();
      if (!busy) onSave();
    }}>
      <label className="bm-label" htmlFor={id}>{label}</label>
      <Input id={id} type={numeric ? 'number' : 'url'} min={numeric ? 0 : undefined} step={numeric ? 1 : undefined}
        aria-label={label} value={value} onValueChange={onChange} autoComplete="off" spellCheck="false"
        placeholder={numeric ? '0' : 'http://localhost:34567'}
        isInvalid={!!error} errorMessage={error} isReadOnly={busy} validationBehavior="aria"
        classNames={{ base: 'bm-field', inputWrapper: 'bm-input-wrap', input: 'bm-input',
          errorMessage: 'bm-error', helperWrapper: 'bm-help' }}
        endContent={<Button className="bm-primary" size="sm" type={busy ? 'button' : 'submit'} aria-disabled={busy}>
          {busy ? t('panel.wait') : action ?? t('save')}
        </Button>} />
    </form>
  );
}
