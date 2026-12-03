import { useEffect, useRef, useState } from 'react';
import { fetchWidgetsInfo } from './widgetsInfo';
import { geocode, saveWidgetSettings, type Place, type WidgetSettingsPatch } from './widgetAdminApi';
import { Switch as RegistrySwitch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NATIVE_FIELD } from '@/components/local/form-dialog';
import { RadioGroup } from '@/components/local/radio-group';
import { cn } from '@/lib/utils';
import { Segment } from '@/components/local/segment';
import './widget-admin.css';

// SPEC-status-widgets AC-026 / UX §7 — Admin Panel → Widgets, after System
// (W-3). Health (SPEC-health-widget §4.6), Clock, Weather and Web search, each
// saving on change like the System switches. Lives in the lazy SettingsPanel
// chunk; styles in widget-admin.css.

export const SEARCH_PRESETS: [string, string][] = [
  ['DuckDuckGo', 'https://duckduckgo.com/?q={query}'],
  ['Google', 'https://www.google.com/search?q={query}'],
  ['Bing', 'https://www.bing.com/search?q={query}'],
  ['Kagi', 'https://kagi.com/search?q={query}'],
  ['Startpage', 'https://www.startpage.com/do/search?q={query}'],
];

type State = {
  healthEnabled: boolean;
  clockEnabled: boolean;
  clockHour12: boolean | null;
  weatherEnabled: boolean;
  weatherPlace: string;
  weatherUnits: 'c' | 'f';
  webSearchEnabled: boolean;
  webSearchUrl: string;
  kidWebSearch: boolean;
};

type Flag = 'idle' | 'saving' | 'saved' | 'error';

function customError(url: string): string {
  if (!url.startsWith('https://')) return 'The address needs to start with https://.';
  if (!url.includes('{query}')) return 'The address needs {query} where the search words go.';
  return '';
}

export default function WidgetsSettings({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [flag, setFlag] = useState<Flag>('idle');
  const [placeQuery, setPlaceQuery] = useState('');
  const [places, setPlaces] = useState<Place[] | 'none' | 'unreachable' | null>(null);
  const [picked, setPicked] = useState('');
  const [custom, setCustom] = useState<string | null>(null);
  const [customErr, setCustomErr] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    void fetchWidgetsInfo().then((i) => {
      if (!live) return;
      if (!i) {
        setLoadFailed(true);
        return;
      }
      const url = i.search.url;
      setState({
        // An older API sends no health block; health is on there.
        healthEnabled: i.health?.enabled !== false,
        clockEnabled: i.clock.enabled,
        clockHour12: i.clock.hour12,
        weatherEnabled: i.weather.enabled,
        weatherPlace: i.weather.place,
        weatherUnits: i.weather.units,
        webSearchEnabled: i.search.enabled,
        webSearchUrl: url,
        kidWebSearch: i.search.kids === true,
      });
      if (!SEARCH_PRESETS.some(([, u]) => u === url)) setCustom(url);
    });
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (loadFailed) {
    return (
      <section data-testid="settings-widgets" className="settings-section widget-config">
        <h3 className="settings-section-title">Widgets</h3>
        <p className="settings-error">Couldn’t load the widget settings.</p>
      </section>
    );
  }
  if (!state) {
    return (
      <section data-testid="settings-widgets" className="settings-section widget-config" aria-busy="true">
        <h3 className="settings-section-title">Widgets</h3>
      </section>
    );
  }
  const s = state;

  // Optimistic: the control moves at once, and a failed save puts it back.
  async function save(patch: WidgetSettingsPatch, local: Partial<State>): Promise<boolean> {
    const prev = s;
    setState({ ...s, ...local });
    setFlag('saving');
    const out = await saveWidgetSettings(patch);
    if (!out) {
      setState(prev);
      setFlag('error');
      return false;
    }
    setState((cur) => (cur ? { ...cur, ...out } : cur));
    setFlag('saved');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlag('idle'), 1600);
    onChanged?.();
    return true;
  }

  async function findPlaces(e: React.FormEvent) {
    e.preventDefault();
    const q = placeQuery.trim();
    if (q.length < 2) return;
    const r = await geocode(q);
    setPlaces(r === 'unreachable' ? r : r.length === 0 ? 'none' : r.slice(0, 5));
  }

  async function pick(p: Place) {
    const round = (n: number) => Math.round(n * 100) / 100;
    setPlaces(null);
    if (await save({ weatherPlace: p.name, weatherLat: round(p.lat), weatherLon: round(p.lon) }, { weatherPlace: p.name })) {
      setPicked(`${p.name}, ${p.country}`);
      setPlaceQuery('');
    }
  }

  const presetValue = custom !== null ? 'custom' : s.webSearchUrl;

  return (
    <section
      data-testid="settings-widgets"
      aria-labelledby="settings-widgets-h"
      className="settings-section widget-config"
    >
      <h3 id="settings-widgets-h" className="settings-section-title">
        Widgets
      </h3>
      <p className="settings-section-note">Shown at the top of everyone’s dashboard.</p>
      <span className="settings-save-flag" role="status" aria-live="polite" data-state={flag}>
        {flag === 'saving' ? 'Saving…' : flag === 'saved' ? 'Saved ✓' : flag === 'error' ? 'Couldn’t save — try again.' : ''}
      </span>
      <dl className="settings-kv">
        <div className="settings-kv-row settings-kv-row--control">
          <dt>
            <span id="widgets-health-label">Health</span>
            <span id="widgets-health-help" className="settings-kv-help">
              The status summary above your apps. Turning it off hides it for everyone.
            </span>
          </dt>
          <dd>
            <Switch
              labelId="widgets-health-label"
              describedBy="widgets-health-help"
              testId="widgets-health"
              on={s.healthEnabled}
              onClick={() => void save({ healthEnabled: !s.healthEnabled }, { healthEnabled: !s.healthEnabled })}
            />
          </dd>
        </div>
        <div className="settings-kv-row settings-kv-row--control">
          <dt id="widgets-clock-label">Clock</dt>
          <dd>
            <Switch
              labelId="widgets-clock-label"
              on={s.clockEnabled}
              onClick={() => void save({ clockEnabled: !s.clockEnabled }, { clockEnabled: !s.clockEnabled })}
            />
          </dd>
        </div>
      </dl>
      <div className="widget-controls">
        {/* R7 — the local RadioGroup (R6): each option says what it shows. */}
        <span id="widgets-clock-format-label" className="settings-kv-help">
          Time
        </span>
        <RadioGroup
          aria-labelledby="widgets-clock-format-label"
          name="widgets-clock-format"
          value={hour12Value(s.clockHour12)}
          onValueChange={(v) => {
            const next = hour12Of(v);
            void save({ clockHour12: next }, { clockHour12: next });
          }}
          options={[
            { value: 'device', label: 'Device’s choice', description: 'Follows this device’s clock setting' },
            { value: '12', label: '12-hour', description: '9:41 PM' },
            { value: '24', label: '24-hour', description: '21:41' },
          ]}
        />
      </div>

      <dl className="settings-kv">
        <div className="settings-kv-row settings-kv-row--control">
          <dt>
            <span id="widgets-weather-label">Weather</span>
            {!s.weatherPlace && <span className="settings-kv-help">Choose a place first.</span>}
          </dt>
          <dd>
            <Switch
              labelId="widgets-weather-label"
              on={s.weatherEnabled}
              disabled={!s.weatherPlace}
              onClick={() => void save({ weatherEnabled: !s.weatherEnabled }, { weatherEnabled: !s.weatherEnabled })}
            />
          </dd>
        </div>
      </dl>
      <div className="widget-controls">
        <form className="flex flex-wrap items-center gap-2" onSubmit={findPlaces}>
          <label htmlFor="widgets-place" className="settings-kv-help">
            Place
          </label>
          <Input
            id="widgets-place"
            className="w-auto flex-1 basis-48"
            type="text"
            autoComplete="off"
            value={placeQuery}
            onChange={(e) => setPlaceQuery(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={placeQuery.trim().length < 2}>
            Find
          </Button>
        </form>
        {Array.isArray(places) ? (
          <ul className="widget-places" aria-label="Places">
            {places.map((p, i) => (
              <li key={`${p.lat},${p.lon},${i}`}>
                <Button type="button" variant="ghost" className="h-auto min-h-9 w-full justify-start py-2 text-left whitespace-normal" onClick={() => void pick(p)}>
                  {[p.name, p.region, p.country].filter(Boolean).join(', ')}
                </Button>
              </li>
            ))}
          </ul>
        ) : places === 'none' ? (
          <p className="settings-kv-help">No places found. Try a nearby town.</p>
        ) : places === 'unreachable' ? (
          <p className="settings-error">Can’t reach the weather service from the server.</p>
        ) : (
          s.weatherPlace && <p className="widget-picked">{picked || s.weatherPlace} ✓</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {/* Named by the visible word, like the Time group (#876 review). */}
          <span id="widgets-units-label" className="settings-kv-help">
            Units
          </span>
          <Segment
            aria-labelledby="widgets-units-label"
            value={s.weatherUnits}
            onValueChange={(u) => void save({ weatherUnits: u }, { weatherUnits: u })}
            options={[
              { value: 'c', label: '°C' },
              { value: 'f', label: '°F' },
            ]}
          />
        </div>
        <p className="settings-kv-help">Weather data by Open-Meteo.com.</p>
      </div>

      <dl className="settings-kv">
        <div className="settings-kv-row settings-kv-row--control">
          <dt id="widgets-search-label">Web search</dt>
          <dd>
            <Switch
              labelId="widgets-search-label"
              on={s.webSearchEnabled}
              onClick={() =>
                void save({ webSearchEnabled: !s.webSearchEnabled }, { webSearchEnabled: !s.webSearchEnabled })
              }
            />
          </dd>
        </div>
      </dl>
      <div className="widget-controls">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="widgets-provider" className="settings-kv-help">
            Search provider
          </label>
          <select
            id="widgets-provider"
            data-slot="native-select"
            className={cn(NATIVE_FIELD, 'h-9 w-auto flex-1 basis-48')}
            value={presetValue}
            onChange={(e) => {
              const v = e.target.value;
              setCustomErr('');
              if (v === 'custom') {
                setCustom('');
                return;
              }
              setCustom(null);
              void save({ webSearchUrl: v }, { webSearchUrl: v });
            }}
          >
            {SEARCH_PRESETS.map(([name, url]) => (
              <option key={url} value={url}>
                {name}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </div>
        {custom !== null && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const url = custom.trim();
              const err = customError(url);
              setCustomErr(err);
              if (!err) void save({ webSearchUrl: url }, { webSearchUrl: url });
            }}
          >
            <label htmlFor="widgets-custom" className="settings-kv-help">
              Custom address
            </label>
            <Input
              id="widgets-custom"
              className="w-auto flex-1 basis-48"
              type="url"
              placeholder="https://search.example/?q={query}"
              value={custom}
              aria-invalid={customErr ? true : undefined}
              onChange={(e) => setCustom(e.target.value)}
            />
            <Button type="submit" variant="outline">
              Save address
            </Button>
            {customErr && (
              <p className="settings-error" role="alert">
                {customErr}
              </p>
            )}
          </form>
        )}
        <Label className="min-h-9 self-start">
          <Checkbox
            checked={s.kidWebSearch}
            onCheckedChange={() => void save({ kidWebSearch: !s.kidWebSearch }, { kidWebSearch: !s.kidWebSearch })}
          />
          Kids can search the web
        </Label>
      </div>
    </section>
  );
}

// The clock's hour12 (null = the device decides) as a radio value, and back.
type Hour12 = 'device' | '12' | '24';
// Only an explicit false is 24-hour; null or a missing value follows the
// device (#876 review).
const hour12Value = (h: boolean | null | undefined): Hour12 => (h === true ? '12' : h === false ? '24' : 'device');
const hour12Of = (v: Hour12): boolean | null => (v === 'device' ? null : v === '12');

// The settings switch, shared with My settings → Widgets: the registry
// `switch` (SPEC-design-system-v2-migration R7). Controlled: it reports a click
// and draws the `on` it is given. Rendered on a native <button type="button">
// so `disabled` stays the real attribute (out of the tab order, never submits
// a form), as the v19 switch was.
export function Switch({
  labelId,
  describedBy,
  testId,
  on,
  drawnOff,
  disabled,
  onClick,
}: {
  labelId: string;
  describedBy?: string;
  testId?: string;
  on: boolean;
  // #777 — draw the switch in the off position whatever `on` is, for a row
  // whose widget shows nothing anyway. aria-checked still says `on`.
  drawnOff?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <RegistrySwitch
      nativeButton
      render={<button type="button" />}
      checked={drawnOff ? false : on}
      aria-checked={on}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      data-testid={testId}
      data-drawn={drawnOff ? 'off' : undefined}
      disabled={disabled}
      onCheckedChange={() => onClick()}
    />
  );
}
