import { splitRoles } from './crewSchedule';

const CREW_BOOKING_ROLES = [
  { value: 'TRADITIONAL_PHOTOGRAPHER', label: 'Traditional Photographer' },
  { value: 'TRADITIONAL_VIDEOGRAPHER', label: 'Traditional Videographer' },
  { value: 'CANDID_PHOTOGRAPHER', label: 'Candid Photographer' },
  { value: 'CINEMATIC_VIDEOGRAPHER', label: 'Cinematic Videographer' },
  { value: 'DRONE', label: 'Drone' },
  { value: 'MOBILE_CONTENT_CREATOR', label: 'Mobile Content Creator' },
  { value: 'TRADITIONAL_PHOTO_EDITOR', label: 'Traditional Photo Editor' },
  { value: 'TRADITIONAL_VIDEO_EDITOR', label: 'Traditional Video Editor' },
  { value: 'CANDID_PHOTO_EDITOR', label: 'Candid Photo Editor' },
  { value: 'CINEMATIC_VIDEO_EDITOR', label: 'Cinematic Video Editor' },
  { value: 'DRONE_EDITOR', label: 'Drone Editor' },
  { value: 'MOBILE_REEL_CONTENT_EDITOR', label: 'Mobile/Reel Content Editor' },
  { value: 'ALBUM_DESIGNER', label: 'Album Designer' },
  { value: 'MANAGER', label: 'Lead Manager' },
  { value: 'OTHER', label: 'Crew Assistant / Other' },
];

type Props = {
  name: string;
  original?: string | null;
  roles: string[];
  onChange: (roles: string[]) => void;
};

export default function BookingRoles({ name, original, roles, onChange }: Props) {
  // Keep older and custom role names available, even after unticking them.
  const saved = splitRoles(original);
  const options = saved.map(value => {
    const key = value.replace(/_/g, ' ').toLowerCase();
    const match = CREW_BOOKING_ROLES.find(o =>
      o.value.replace(/_/g, ' ').toLowerCase() === key || o.label.toLowerCase() === key
    );
    return { value, label: match?.label || value.replace(/_/g, ' ') };
  });
  const choices = [
    ...options,
    ...CREW_BOOKING_ROLES.filter(o => !options.some(other => other.label === o.label)),
  ];
  return (
    <fieldset className="rounded-lg border border-gray-200 p-3">
      <legend className="px-1 text-sm font-semibold text-gray-800">Roles for {name} *</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-60 sm:max-h-72 overflow-y-auto">
        {choices.map(({ value, label }) => {
          const checked = roles.includes(value);
          return (
            <label key={value} className={'flex cursor-pointer items-center gap-2 rounded-md p-2 text-xs break-words ' +
              (checked ? 'bg-amber-50 font-semibold text-amber-900' : 'text-gray-700 hover:bg-gray-50')}>
              <input type="checkbox" className="size-4 shrink-0 accent-[#9A7318]" checked={checked}
                onChange={() => onChange(checked ? roles.filter(role => role !== value) : [...roles, value])} />
              {label}
            </label>
          );
        })}
      </div>
      <p className={'mt-2 text-xs ' + (roles.length ? 'text-gray-500' : 'text-red-700')}>
        {roles.length ? roles.length + (roles.length === 1 ? ' role selected' : ' roles selected') : 'Select at least one role.'}
      </p>
    </fieldset>
  );
}
