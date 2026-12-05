import { CalendarPlus, Check, Megaphone, Pencil, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, fmtSana } from '../../../api';
import { useCrm } from '../../../crm/malumot';
import { davomiylik, isoDan, mahalliyKiritma, PROBNIY_NATIJA_NOMI, useTalimHolat, type LidYoli, type Rol } from '../../../crm/talim';
import { useT } from '../../../i18n';
import './lid-hisobot.css';

interface Jarayon {
  operatorSeatId: string | null;
  sotuvchiSeatId: string | null;
  probniyUstozSeatId: string | null;
  asosiyUstozSeatId: string | null;
  groupId: string | null;
  groupName: string | null;
  nextContactAt: string | null;
  ad: { campaignId: string | null; campaignName: string | null; adsetId: string | null; adsetName: string | null; adId: string | null; adName: string | null; formId: string | null };
  utm: Record<string, string>;
  trials: { id: string; kind: 'probniy' | 'birinchi_dars'; scheduledAt: string; teacherSeatId: string | null; sotuvchiSeatId: string | null; attended: boolean | null; result: string | null; note: string | null }[];
}

const ROL_USTUNI: Record<Rol, keyof Pick<Jarayon, 'operatorSeatId' | 'sotuvchiSeatId' | 'probniyUstozSeatId' | 'asosiyUstozSeatId'>> = {
  operator: 'operatorSeatId',
  sotuvchi: 'sotuvchiSeatId',
  probniy_ustoz: 'probniyUstozSeatId',
  asosiy_ustoz: 'asosiyUstozSeatId',
};
const ROL_NOMI: Record<Rol, string> = { operator: '1. Operator', sotuvchi: '2. Sotuvchi', probniy_ustoz: '3. Probniy ustoz', asosiy_ustoz: '4. Asosiy ustoz' };

/**
 * Lid kartasidagi "O'quv jarayoni" bloki (faqat o'quv markazi voronkasidagi
 * lidlarda): ketma-ket mas'ullar, guruh, keyingi aloqa, reklama manbasi,
 * probniy/1-dars yozuvlari (keldi/kelmadi, natija).
 */
export function JarayonPanel({ dealId, stageRole, responsibleSeatId, onOzgardi }: { dealId: string; stageRole: Rol | null; responsibleSeatId: string | null; onOzgardi: () => Promise<void> | void }) {
  const { base, holat } = useCrm();
  const t = useT();
  const { holat: th } = useTalimHolat();
  const [j, setJ] = useState<Jarayon | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const [yangiSinov, setYangiSinov] = useState<{ kind: 'probniy' | 'birinchi_dars'; vaqt: string; ustoz: string; sotuvchi: string; izoh: string } | null>(null);
  const [reklamaTahrir, setReklamaTahrir] = useState(false);
  const [yol, setYol] = useState<LidYoli | null>(null);
  const yukla = useCallback(async () => {
    try {
      const [jr, yl] = await Promise.all([api.get<Jarayon>(`${base}/deals/${dealId}/jarayon`), api.get<LidYoli>(`${base}/deals/${dealId}/yol`)]);
      setJ(jr);
      setYol(yl);
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  }, [base, dealId, t]);
  useEffect(() => {
    void yukla();
  }, [yukla]);

  const rahbar = holat.canManageAll;
  const ozimniki = holat.seatId !== null && responsibleSeatId === holat.seatId;
  const yozaOladi = rahbar || ozimniki;
  const saqla = async (tana: Record<string, unknown>) => {
    setXato(null);
    try {
      await api.patch(`${base}/deals/${dealId}/jarayon`, tana);
      await yukla();
      await onOzgardi();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  const sinovBelgila = async (id: string, tana: Record<string, unknown>) => {
    setXato(null);
    try {
      await api.patch(`${base}/talim/probniy/${id}`, tana);
      await yukla();
      await onOzgardi();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  if (!th || !j) return null;
  const xodimlar = (rol: 'operator' | 'sotuvchi' | 'ustoz') => {
    const r = th.xodimlar.filter((x) => x.isActive && x.roles.includes(rol));
    return r.length ? r : th.xodimlar.filter((x) => x.isActive);
  };
  const ism = (id: string | null) => (id ? (th.xodimlar.find((x) => x.id === id)?.name ?? '—') : '—');
  const reklamaBor = Boolean(j.ad.campaignName || j.ad.campaignId || j.ad.adName || j.ad.adId || j.ad.formId);
  const kechikdi = j.nextContactAt && new Date(j.nextContactAt).getTime() < Date.now();

  return (
    <section className="ms-blok">
      <header className="ms-blok-bosh">
        <h2>{t("O'quv jarayoni")}</h2>
      </header>
      {xato && <div className="xato-qator">{xato}</div>}
      <div className="lh-jarayon-rollar">
        {(Object.keys(ROL_USTUNI) as Rol[]).map((r) => {
          const ustun = ROL_USTUNI[r];
          const rolXodimi = r === 'operator' ? 'operator' : r === 'sotuvchi' ? 'sotuvchi' : 'ustoz';
          const mumkin = r === 'operator' ? rahbar : yozaOladi;
          return (
            <label key={r}>
              <span className={stageRole === r ? 'lh-hozir' : undefined} title={stageRole === r ? t('Hozirgi bosqich shu odamniki') : undefined}>
                {t(ROL_NOMI[r])}
              </span>
              {mumkin ? (
                <select className="input" value={j[ustun] ?? ''} onChange={(e) => void saqla({ [ustun]: e.target.value || null })}>
                  <option value="">{t('— biriktirilmagan —')}</option>
                  {xodimlar(rolXodimi).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{ism(j[ustun])}</span>
              )}
            </label>
          );
        })}
        <label>
          <span>{t('Guruh')}</span>
          {yozaOladi ? (
            <select className="input" value={j.groupId ?? ''} onChange={(e) => void saqla({ groupId: e.target.value || null })}>
              <option value="">{t('— guruhsiz —')}</option>
              {th.guruhlar.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : (
            <span>{j.groupName ?? '—'}</span>
          )}
        </label>
        <label>
          <span style={kechikdi ? { color: 'var(--past)' } : undefined}>{t('Keyingi aloqa')}</span>
          {yozaOladi ? (
            <input
              className="input"
              type="datetime-local"
              defaultValue={mahalliyKiritma(j.nextContactAt)}
              key={j.nextContactAt ?? 'bosh'}
              onBlur={(e) => {
                const v = isoDan(e.target.value);
                if (v !== j.nextContactAt) void saqla({ nextContactAt: v });
              }}
            />
          ) : (
            <span>{j.nextContactAt ? fmtSana(j.nextContactAt) : '—'}</span>
          )}
        </label>
      </div>

      <div className="lh-reklama-info">
        <b style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <Megaphone aria-hidden="true" width={14} /> {t('Reklama manbasi')}
          {rahbar && (
            <button type="button" className="btn ikkinchi kichik" aria-label={t('Tahrirlash')} onClick={() => setReklamaTahrir((v) => !v)}>
              <Pencil aria-hidden="true" width={12} />
            </button>
          )}
        </b>
        {reklamaTahrir ? (
          <ReklamaTahrir
            ad={j.ad}
            onSaqla={async (ad) => {
              await saqla({ ad });
              setReklamaTahrir(false);
            }}
          />
        ) : reklamaBor ? (
          <>
            {j.ad.campaignName || j.ad.campaignId ? <span>{t('Kampaniya')}: {j.ad.campaignName ?? j.ad.campaignId}</span> : null}
            {j.ad.adsetName || j.ad.adsetId ? <span>{t('Adset')}: {j.ad.adsetName ?? j.ad.adsetId}</span> : null}
            {j.ad.adName || j.ad.adId ? <span>{t('Reklama (ad)')}: {j.ad.adName ?? j.ad.adId}</span> : null}
            {j.ad.formId && <span>{t('Forma')}: {j.ad.formId}</span>}
            {Object.entries(j.utm ?? {}).map(([k, v]) => (
              <span key={k}>
                {k}: {v}
              </span>
            ))}
          </>
        ) : (
          <span>{t('Reklamadan emas (yoki ma’lumot kelmagan).')}</span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {j.trials.map((s) => (
          <div key={s.id} className="lh-sinov">
            <div className="lh-sinov-bosh">
              <b>
                {s.kind === 'probniy' ? t('Probniy') : t('1-dars')} · {fmtSana(s.scheduledAt)}
              </b>
              {yozaOladi && (
                <button
                  type="button"
                  className="btn ikkinchi kichik"
                  aria-label={t('O‘chirish')}
                  onClick={async () => {
                    if (!window.confirm(t('Bu yozuvni o‘chirasizmi?'))) return;
                    await api.del(`${base}/talim/probniy/${s.id}`);
                    await yukla();
                  }}
                >
                  <Trash2 aria-hidden="true" width={13} />
                </button>
              )}
            </div>
            <span className="yordam">
              {t('Ustoz')}: {ism(s.teacherSeatId)}
              {s.kind === 'probniy' && s.sotuvchiSeatId ? ` · ${t('Sotuvchi')}: ${ism(s.sotuvchiSeatId)}` : ''}
            </span>
            <div className="lh-sinov-amal">
              <button type="button" className="btn ikkinchi" aria-pressed={s.attended === true} onClick={() => void sinovBelgila(s.id, { attended: true })}>
                <Check aria-hidden="true" width={13} /> {t('Keldi')}
              </button>
              <button type="button" className="btn ikkinchi" aria-pressed={s.attended === false} onClick={() => void sinovBelgila(s.id, { attended: false })}>
                <X aria-hidden="true" width={13} /> {t('Kelmadi')}
              </button>
            </div>
            {s.attended && (
              <div className="lh-sinov-amal">
                {(s.kind === 'probniy' ? ['dars_sotildi', 'oylab_koradi', 'rad'] : ['kurs_sotildi', 'oylab_koradi', 'rad']).map((n) => (
                  <button key={n} type="button" className="btn ikkinchi" aria-pressed={s.result === n} onClick={() => void sinovBelgila(s.id, { result: s.result === n ? null : n })}>
                    {t(PROBNIY_NATIJA_NOMI[n] ?? n)}
                  </button>
                ))}
              </div>
            )}
            {s.note && <span className="yordam">{s.note}</span>}
          </div>
        ))}
      </div>

      {yozaOladi &&
        (yangiSinov ? (
          <div className="lh-sinov">
            <div className="lh-sinov-amal">
              <button type="button" className="btn ikkinchi" aria-pressed={yangiSinov.kind === 'probniy'} onClick={() => setYangiSinov({ ...yangiSinov, kind: 'probniy' })}>
                {t('Probniy')}
              </button>
              <button type="button" className="btn ikkinchi" aria-pressed={yangiSinov.kind === 'birinchi_dars'} onClick={() => setYangiSinov({ ...yangiSinov, kind: 'birinchi_dars' })}>
                {t('1-dars')}
              </button>
            </div>
            <div className="lh-jarayon-rollar">
              <label>
                <span>{t('Vaqt')}</span>
                <input className="input" type="datetime-local" value={yangiSinov.vaqt} onChange={(e) => setYangiSinov({ ...yangiSinov, vaqt: e.target.value })} />
              </label>
              <label>
                <span>{yangiSinov.kind === 'probniy' ? t('Probniy ustoz') : t('Asosiy ustoz')}</span>
                <select className="input" value={yangiSinov.ustoz} onChange={(e) => setYangiSinov({ ...yangiSinov, ustoz: e.target.value })}>
                  <option value="">{t('— tanlang —')}</option>
                  {xodimlar('ustoz').map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              {yangiSinov.kind === 'probniy' && (
                <label>
                  <span>{t('Sotuvchi (taqdimot)')}</span>
                  <select className="input" value={yangiSinov.sotuvchi} onChange={(e) => setYangiSinov({ ...yangiSinov, sotuvchi: e.target.value })}>
                    <option value="">{t('— keyin —')}</option>
                    {xodimlar('sotuvchi').map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span>{t('Izoh')}</span>
                <input className="input" maxLength={2000} value={yangiSinov.izoh} onChange={(e) => setYangiSinov({ ...yangiSinov, izoh: e.target.value })} />
              </label>
            </div>
            <div className="lh-sinov-amal">
              <button
                type="button"
                className="btn"
                disabled={!yangiSinov.vaqt}
                onClick={async () => {
                  setXato(null);
                  try {
                    await api.post(`${base}/deals/${dealId}/probniy`, {
                      kind: yangiSinov.kind,
                      scheduledAt: isoDan(yangiSinov.vaqt),
                      teacherSeatId: yangiSinov.ustoz || null,
                      sotuvchiSeatId: yangiSinov.kind === 'probniy' ? yangiSinov.sotuvchi || null : null,
                      note: yangiSinov.izoh || null,
                    });
                    setYangiSinov(null);
                    await yukla();
                    await onOzgardi();
                  } catch (e) {
                    setXato(e instanceof ApiError ? t(e.message) : String(e));
                  }
                }}
              >
                {t('Yozish')}
              </button>
              <button type="button" className="btn ikkinchi" onClick={() => setYangiSinov(null)}>
                {t('Bekor qilish')}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="ms-biriktir btn ikkinchi" onClick={() => setYangiSinov({ kind: j.trials.some((x) => x.kind === 'probniy' && x.attended) ? 'birinchi_dars' : 'probniy', vaqt: '', ustoz: '', sotuvchi: '', izoh: '' })}>
            <CalendarPlus aria-hidden="true" width={15} /> {t('Probniy / 1-darsga yozish')}
          </button>
        ))}

      {yol && yol.qadamlar.length > 0 && (
        <div>
          <b style={{ fontSize: 13 }}>{t("Mijoz yo'li")}</b>
          <ol className="lh-yol" style={{ marginTop: 8 }}>
            {yol.qadamlar.map((q, i) => (
              <li key={i} className={q.hozir ? 'hozir' : undefined}>
                <span className="nuqta" style={{ background: q.rang ?? 'var(--ia)' }} />
                <b>{q.bosqich ?? '—'}</b>
                <span className="yordam">
                  {fmtSana(q.sana)}
                  {q.turdiSoat !== null && (
                    <>
                      {' · '}
                      <span className={q.hozir && q.tur === 'open' && q.turdiSoat > 72 ? 'uzoq' : undefined}>
                        {q.hozir ? t('{v} dan beri', { v: davomiylik(q.turdiSoat, t) }) : t('{v} turdi', { v: davomiylik(q.turdiSoat, t) })}
                      </span>
                    </>
                  )}
                </span>
                <span className="yordam">
                  {t("Mas'ul")}: {q.masul ?? '—'}
                  {q.kim ? ` · ${t("o'tkazdi")}: ${q.kim}` : ''}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function ReklamaTahrir({ ad, onSaqla }: { ad: Jarayon['ad']; onSaqla: (ad: Record<string, string | null>) => Promise<void> }) {
  const t = useT();
  const [f, setF] = useState({ campaignName: ad.campaignName ?? '', adsetName: ad.adsetName ?? '', adName: ad.adName ?? '' });
  return (
    <div className="lh-jarayon-rollar">
      <label>
        <span>{t('Kampaniya')}</span>
        <input className="input" value={f.campaignName} onChange={(e) => setF({ ...f, campaignName: e.target.value })} />
      </label>
      <label>
        <span>{t('Adset')}</span>
        <input className="input" value={f.adsetName} onChange={(e) => setF({ ...f, adsetName: e.target.value })} />
      </label>
      <label>
        <span>{t('Reklama (ad)')}</span>
        <input className="input" value={f.adName} onChange={(e) => setF({ ...f, adName: e.target.value })} />
      </label>
      <button type="button" className="btn" onClick={() => void onSaqla({ campaignName: f.campaignName || null, adsetName: f.adsetName || null, adName: f.adName || null })}>
        {t('Saqlash')}
      </button>
    </div>
  );
}
