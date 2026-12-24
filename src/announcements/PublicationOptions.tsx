import type { Placement, Visibility } from './model'

export function PublicationOptions({ sections, visibility, onSections, onVisibility, internalOnly = false }: { sections: Placement[]; visibility: Visibility; onSections: (value: Placement[]) => void; onVisibility: (value: Visibility) => void; internalOnly?: boolean }) {
  return <fieldset className="publication-options"><legend>Sekcje i widoczność</legend>
    {([['news', 'Aktualności'], ['activity', 'Działalność']] as const).map(([value, label]) => <label key={value}><input type="checkbox" checked={sections.includes(value)} onChange={event => onSections(event.target.checked ? [...sections, value] : sections.filter(p => p !== value))}/>{label}</label>)}
    <label><input type="checkbox" checked={visibility === 'public'} disabled={internalOnly} onChange={event => onVisibility(event.target.checked ? 'public' : 'members')}/>Publiczne</label>
    <p>Odznaczone — dostęp tylko dla zalogowanych członków</p>
    {!sections.length && <p role="alert">Wybierz co najmniej jedną sekcję.</p>}
    {internalOnly && <p>Ten materiał jest przeznaczony wyłącznie dla członków.</p>}
  </fieldset>
}
