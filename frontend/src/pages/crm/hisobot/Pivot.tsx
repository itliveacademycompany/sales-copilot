import { FileSpreadsheet, FileText, Play, Save, Share2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../../api';
import { csvYukla, xlsxYukla, type Katak } from '../../../components/qongiroq/eksport';
import { useCrm } from '../../../crm/malumot';
import { foizFmt, KESIM_NOMI, KESIMLAR, METRIKA_NOMI, sonFmt, type DrillSorov, type Filtr, type Kesim, type Metrika, type PivotNatija, type PivotSozlama } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { useDrill } from './umumiy';

/** Pivotda tanlanadigan metrikalar (hodisa bo'yicha). */
const PIVOT_METRIKALARI: Metrika[] = ['lid', 'qongiroq', 'kotarmadi', 'yozildi', 'keldi', 'dars_yozildi', 'dars_keldi', 'tolov', 'rad', 'sifatsiz', 'reklamali_lid', 'etirozli', 'kechikkan', 'ochiq'];

interface Saqlangan {
  id: string;
  name: string;
  config: { pivot: PivotSozlama; filtr?: Partial<Filtr> };
  shared: boolean;
  mine: boolean;
}

const STANDART: PivotSozlama = { qator: 'operator', ustun: 'kurs', korsatkich: { tur: 'soni', metrika: 'lid' } };

export function PivotQuruvchi({ filtr, rahbar, onFiltr }: { filtr: Filtr; rahbar: boolean; onFiltr: (f: Partial<Filtr>) => void }) {
  const { base } = useCrm();
  const { nomlar, och } = useDrill();
  const t = useT();
  const [s, setS] = useState<PivotSozlama>(STANDART);
  const [natija, setNatija] = useState<PivotNatija | null>(null);
  const [band, setBand] = useState(false);
  const [xato, setXato] = useState<string | null>(null);
  const [saqlanganlar, setSaqlanganlar] = useState<Saqlangan[]>([]);
  const [nom, setNom] = useState('');
  const [jamoaga, setJamoaga] = useState(false);

  const yuklaSaqlangan = useCallback(async () => {
    const r = await api.get<{ items: Saqlangan[] }>(`${base}/talim/hisobotlar`);
    setSaqlanganlar(r.items);
  }, [base]);
  useEffect(() => {
    void yuklaSaqlangan();
  }, [yuklaSaqlangan]);

  const hisobla = useCallback(
    async (p: PivotSozlama = s) => {
      setBand(true);
      setXato(null);
      try {
        setNatija(await api.post<PivotNatija>(`${base}/talim/pivot`, { filtr, pivot: p }));
      } catch (e) {
        setXato(e instanceof ApiError ? t(e.message) : String(e));
      } finally {
        setBand(false);
      }
    },
    [base, filtr, s, t],
  );
  // Filtr o'zgarsa — qayta hisoblash
  useEffect(() => {
    void hisobla();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtr]);

  const { qatorlar, ustunlar, katak } = useMemo(() => {
    const k = natija?.katak ?? [];
    const q = [...new Set(k.map((x) => x.qator))];
    const u = [...new Set(k.map((x) => x.ustun))];
    const tart = (kesim: Kesim) => (a: string | null, b: string | null) =>
      ['kun', 'hafta', 'oy'].includes(kesim) ? String(a).localeCompare(String(b)) : nomlar.kesim(kesim, a).localeCompare(nomlar.kesim(kesim, b), 'uz');
    q.sort(tart(natija?.sozlama.qator ?? s.qator));
    if (natija?.sozlama.ustun) u.sort(tart(natija.sozlama.ustun));
    const map = new Map(k.map((x) => [`${x.qator}|${x.ustun}`, x]));
    return { qatorlar: q, ustunlar: u, katak: map };
  }, [natija, nomlar, s.qator]);

  const ns = natija?.sozlama ?? s;
  const tur = ns.korsatkich.tur;
  const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '' : tur === 'konversiya' ? foizFmt(v) : sonFmt(v, tur === 'soni' ? 0 : 2));
  const drillFor = (q: string | null, u: string | null): DrillSorov => {
    const kesimlar: DrillSorov['kesimlar'] = { [ns.qator]: q };
    if (ns.ustun) kesimlar[ns.ustun] = u;
    return tur === 'konversiya' ? { metrika: ns.korsatkich.maxraj ?? 'lid', vaShart: ns.korsatkich.metrika, kesimlar } : { metrika: ns.korsatkich.metrika, kesimlar };
  };
  const qatorJami = (q: string | null) => {
    const xs = ustunlar.map((u) => katak.get(`${q}|${u}`)).filter(Boolean) as PivotNatija['katak'];
    if (tur === 'soni' || tur === 'summa') return xs.reduce((a, x) => a + (x.qiymat ?? 0), 0);
    if (tur === 'konversiya') {
      const sur = xs.reduce((a, x) => a + (x.surat ?? 0), 0);
      const max = xs.reduce((a, x) => a + (x.maxraj ?? 0), 0);
      return max ? Math.round((sur / max) * 1000) / 10 : null;
    }
    const n = xs.reduce((a, x) => a + (x.maxraj ?? 0), 0);
    return n ? Math.round((xs.reduce((a, x) => a + (x.qiymat ?? 0) * (x.maxraj ?? 0), 0) / n) * 100) / 100 : null;
  };
  const sarlavhaMatni = `${t(KESIM_NOMI[ns.qator])}${ns.ustun ? ` × ${t(KESIM_NOMI[ns.ustun])}` : ''} — ${t(METRIKA_NOMI[ns.korsatkich.metrika])}`;
  const eksport = (fmtTur: 'xlsx' | 'csv') => {
    const sar = [t(KESIM_NOMI[ns.qator]), ...ustunlar.map((u) => (ns.ustun ? nomlar.kesim(ns.ustun, u) : t('Qiymat'))), ...(ns.ustun ? [t('Jami')] : [])];
    const rows: Katak[][] = qatorlar.map((q) => [nomlar.kesim(ns.qator, q), ...ustunlar.map((u) => katak.get(`${q}|${u}`)?.qiymat ?? null), ...(ns.ustun ? [qatorJami(q)] : [])]);
    if (fmtTur === 'xlsx') xlsxYukla(`${sarlavhaMatni}.xlsx`, sar, rows);
    else csvYukla(`${sarlavhaMatni}.csv`, sar, rows);
  };

  const saqla = async () => {
    if (!nom.trim()) return;
    await api.post(`${base}/talim/hisobotlar`, { name: nom.trim(), config: { pivot: s, filtr }, shared: jamoaga });
    setNom('');
    await yuklaSaqlangan();
  };

  return (
    <div className="card ci-blok">
      <div className="ci-blok-bosh">
        <h2>{t('Pivot quruvchi')}</h2>
        {saqlanganlar.length > 0 && (
          <div className="lh-saqlangan" aria-label={t('Saqlangan hisobotlar')}>
            {saqlanganlar.map((x) => (
              <span key={x.id} className="lh-chip">
                <button
                  type="button"
                  onClick={() => {
                    setS(x.config.pivot);
                    if (x.config.filtr) onFiltr(x.config.filtr);
                    void hisobla(x.config.pivot);
                  }}
                  title={t('Ochish')}
                >
                  {x.shared && <Share2 aria-label={t('Jamoaga')} />} {x.name}
                </button>
                {x.mine && (
                  <button
                    type="button"
                    aria-label={t('O‘chirish')}
                    onClick={async () => {
                      if (!window.confirm(t('«{n}» hisobotini o‘chirasizmi?', { n: x.name }))) return;
                      await api.del(`${base}/talim/hisobotlar/${x.id}`);
                      await yuklaSaqlangan();
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="lh-pivot-sozlama">
        <label>
          {t('Qatorlar')}
          <select className="input" value={s.qator} onChange={(e) => setS({ ...s, qator: e.target.value as Kesim })}>
            {KESIMLAR.map((k) => (
              <option key={k} value={k}>
                {t(KESIM_NOMI[k])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Ustunlar')}
          <select className="input" value={s.ustun ?? ''} onChange={(e) => setS({ ...s, ustun: (e.target.value || null) as Kesim | null })}>
            <option value="">{t('— yo‘q —')}</option>
            {KESIMLAR.filter((k) => k !== s.qator).map((k) => (
              <option key={k} value={k}>
                {t(KESIM_NOMI[k])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Ko'rsatkich")}
          <select className="input" value={s.korsatkich.tur} onChange={(e) => setS({ ...s, korsatkich: { ...s.korsatkich, tur: e.target.value as PivotSozlama['korsatkich']['tur'], maxraj: e.target.value === 'konversiya' ? (s.korsatkich.maxraj ?? 'lid') : undefined } })}>
            <option value="soni">{t('Soni')}</option>
            <option value="konversiya">{t('Konversiya %')}</option>
            <option value="summa">{t('Summa')}</option>
            <option value="ortacha">{t("O'rtacha")}</option>
          </select>
        </label>
        <label>
          {s.korsatkich.tur === 'konversiya' ? t('Surat (natija)') : t('Qaysi lidlar')}
          <select className="input" value={s.korsatkich.metrika} onChange={(e) => setS({ ...s, korsatkich: { ...s.korsatkich, metrika: e.target.value as Metrika } })}>
            {PIVOT_METRIKALARI.map((m) => (
              <option key={m} value={m}>
                {t(METRIKA_NOMI[m])}
              </option>
            ))}
          </select>
        </label>
        {s.korsatkich.tur === 'konversiya' && (
          <label>
            {t('Maxraj (kimlardan)')}
            <select className="input" value={s.korsatkich.maxraj ?? 'lid'} onChange={(e) => setS({ ...s, korsatkich: { ...s.korsatkich, maxraj: e.target.value as Metrika } })}>
              {PIVOT_METRIKALARI.map((m) => (
                <option key={m} value={m}>
                  {t(METRIKA_NOMI[m])}
                </option>
              ))}
            </select>
          </label>
        )}
        {(s.korsatkich.tur === 'summa' || s.korsatkich.tur === 'ortacha') && (
          <label>
            {t('Nimaning')}
            <select className="input" value={s.korsatkich.qiymat ?? 'summa'} onChange={(e) => setS({ ...s, korsatkich: { ...s.korsatkich, qiymat: e.target.value as 'summa' | 'yosh' } })}>
              <option value="summa">{t('Bitim summasi')}</option>
              <option value="yosh">{t('Yosh')}</option>
            </select>
          </label>
        )}
        <button type="button" className="btn" disabled={band} onClick={() => void hisobla()}>
          <Play aria-hidden="true" /> {band ? t('Hisoblanmoqda…') : t('Hisoblash')}
        </button>
      </div>
      <div className="lh-qator-forma">
        <label>
          {t('Hisobot nomi')}
          <input className="input" value={nom} maxLength={120} placeholder={t('Masalan: Operator × kurs, shu oy')} onChange={(e) => setNom(e.target.value)} />
        </label>
        {rahbar && (
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={jamoaga} onChange={(e) => setJamoaga(e.target.checked)} /> {t('Jamoaga ko‘rinsin')}
          </label>
        )}
        <button type="button" className="btn ikkinchi" disabled={!nom.trim()} onClick={() => void saqla()}>
          <Save aria-hidden="true" /> {t('Saqlash')}
        </button>
      </div>
      {xato && <div className="xato-qator">{xato}</div>}
      {natija && (
        <>
          <div className="lh-blok-amallar" style={{ justifyContent: 'space-between' }}>
            <span className="yordam">{sarlavhaMatni}</span>
            <span className="lh-blok-amallar">
              <button type="button" className="btn ikkinchi kichik" onClick={() => eksport('xlsx')}>
                <FileSpreadsheet aria-hidden="true" /> Excel
              </button>
              <button type="button" className="btn ikkinchi kichik" onClick={() => eksport('csv')}>
                <FileText aria-hidden="true" /> CSV
              </button>
            </span>
          </div>
          {qatorlar.length === 0 ? (
            <p className="lh-izoh">{t('Bu davrda ma’lumot yo‘q.')}</p>
          ) : (
            <div className="lh-jadval-qobiq">
              <table className="lh-jadval lh-pivot-jadval">
                <thead>
                  <tr>
                    <th>{t(KESIM_NOMI[ns.qator])}</th>
                    {ustunlar.map((u) => (
                      <th key={String(u)} className="ong">
                        {ns.ustun ? nomlar.kesim(ns.ustun, u) : t(METRIKA_NOMI[ns.korsatkich.metrika])}
                      </th>
                    ))}
                    {ns.ustun && <th className="ong">{t('Jami')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {qatorlar.map((q) => (
                    <tr key={String(q)}>
                      <td className="matn">{nomlar.kesim(ns.qator, q)}</td>
                      {ustunlar.map((u) => {
                        const x = katak.get(`${q}|${u}`);
                        const ochiladi = x && (tur === 'konversiya' ? (x.maxraj ?? 0) > 0 : (x.qiymat ?? 0) !== 0);
                        return (
                          <td key={String(u)} className="ong">
                            {ochiladi ? (
                              <button type="button" className="lh-son" onClick={() => och(`${nomlar.kesim(ns.qator, q)}${ns.ustun ? ` × ${nomlar.kesim(ns.ustun, u)}` : ''}`, drillFor(q, u))} title={tur === 'konversiya' ? `${x!.surat} / ${x!.maxraj}` : undefined}>
                                {fmt(x!.qiymat)}
                              </button>
                            ) : (
                              <span className="lh-son nol">{x ? fmt(x.qiymat) : ''}</span>
                            )}
                          </td>
                        );
                      })}
                      {ns.ustun && <td className="ong">{fmt(qatorJami(q))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {tur === 'konversiya' && <p className="lh-izoh">{t('Konversiya katagini bossangiz — maxrajdagi lidlardan natijaga yetganlari ochiladi.')}</p>}
        </>
      )}
    </div>
  );
}
