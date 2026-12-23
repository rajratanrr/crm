import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function PasswordField({
  label,
  name,
  minLength,
}: {
  label: string;
  name: 'password' | 'newPassword';
  minLength?: number;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-sm">
        {label}
        {minLength && ' (at least ' + minLength + ' characters)'}
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          className="input pr-11"
          name={name}
          autoComplete={name === 'password' ? 'current-password' : 'new-password'}
          minLength={minLength}
          required
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 px-3 text-slate-500 hover:text-slate-800"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}
