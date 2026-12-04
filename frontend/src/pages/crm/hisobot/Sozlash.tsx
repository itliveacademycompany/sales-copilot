import { CheckCircle2, Plus, RefreshCw, Send, Trash2, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, fmtSana } from '../../../api';
import { useCrm } from '../../../crm/malumot';
import { sonFmt, type TalimHolat, type XodimRoli } from '../../../crm/talim';
import { useT } from '../../../i18n';

const ROL_NOMI: Record<XodimRoli, string> = { operator: 'Call operator', sotuvchi: 'Sotuvchi', ustoz: 'Ustoz' };

/** Rahbar: xodim rollari, kunlik hisobot, Meta reklama sarfi (avto + qo'lda). */
export function Sozlash({ th, onOzgardi }: { th: TalimHolat; onOzgardi: () => Promise<void> }) {
  const t = useT();
  return (
    <div className="lh-sozlama-tor">
      <Rollar th={th} onOzgardi={onOzgardi} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Kunlik th={th} onOzgardi={onOzgardi} />
        <MetaReklama th={th} onOzgardi={onOzgardi} />
      </div>
      <QoldaSarf valyuta={th.sozlama.valyuta} />
      <section className="card ci-blok">
        <h2>{t('Jarayon qanday ishlaydi')}</h2>
        <ol className="lh-izoh" style={{ paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>{t('Lid tushadi (Meta Lead Ads, Make, forma, Telegram yoki qo‘lda) — «Yangi lid», mas‘ul — navbatdagi operator.')}</li>
          <li>{t('Call operator (1-mas‘ul) bog‘lanadi va tashrifni sotadi: probniy yozilsa lid «Probniyni eslatish kerak»ga o‘tadi.')}</li>
          <li>{t('Tashrifda sotuvchi (2-mas‘ul) taqdimot qiladi va probniyni sotadi; probniy ustoz 20 daqiqa individual shug‘ullanib 1-darsni sotadi.')}</li>
          <li>{t('1-dars sotilsa lid sotuvchiga o‘tadi («Darsni eslatish kerak»), asosiy ustoz kursni sotadi → «To‘lov qilishi kerak» → «To‘lov qildi».')}</li>
          <li>{t('Ko‘tarmadi, qayta aloqa, sifatsiz lid va rad — alohida hisoblanadi; keyingi aloqa sanasi o‘tib ketsa «muddati o‘tgan» bo‘ladi.')}</li>
        </ol>
      </section>
    </div>
  );
}

function Rollar({ th, onOzgardi }: { th: TalimHolat; onOzgardi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const [xato, setXato] = useState<string | null>(null);
  const almashtir = async (seatId: string, roles: XodimRoli[]) => {
    try {
      await api.put(`${base}/talim/xodim-rollari`, { seatId, roles });
      setXato(null);
      await onOzgardi();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  return (
    <section className="card ci-blok lh-rollar">
      <h2>{t('Xodimlar vazifasi')}</h2>
      <p className="lh-izoh">{t('Operator — lidga birinchi bog‘lanadi va tashrifni sotadi; sotuvchi — taqdimot va to‘lov; ustoz — probniy va guruh darslari. Bir odamda bir nechta bo‘lishi mumkin. Lid taqsimotini (navbat bilan) CRM sozlamalarida operatorlarga yoqing.')}</p>
      {xato && <div className="xato-qator">{xato}</div>}
      <div className="lh-jadval-qobiq">
        <table className="lh-jadval">
          <thead>
            <tr>
              <th>{t('Xodim')}</th>
              <th>{t('Vazifasi')}</th>
            </tr>
          </thead>
          <tbody>
            {th.xodimlar
              .filter((x) => x.isActive)
              .map((x) => (
                <tr key={x.id}>
                  <td className="matn">{x.name}</td>
                  <td>
                    <span className="lh-rol-tanlov">
                      {(Object.keys(ROL_NOMI) as XodimRoli[]).map((r) => (
                        <label key={r}>
                          <input
                            type="checkbox"
                            checked={x.roles.includes(r)}
                            onChange={(e) => void almashtir(x.id, e.target.checked ? [...x.roles, r] : x.roles.filter((y) => y !== r))}
                          />
                          {t(ROL_NOMI[r])}
                        </label>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Kunlik({ th, onOzgardi }: { th: TalimHolat; onOzgardi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const k = th.sozlama.kunlik;
  const [soat, setSoat] = useState(k.soat);
  const [natija, setNatija] = useState<{ ok: boolean; matn: string } | null>(null);
  const [band, setBand] = useState(false);
  const saqla = async (yoqilgan: boolean, s = soat) => {
    await api.patch(`${base}/talim/sozlama`, { kunlik: { yoqilgan, soat: s } });
    await onOzgardi();
  };
  const sina = async () => {
    setBand(true);
    try {
      const r = await api.post<{ yuborildi: boolean; sabab?: string }>(`${base}/talim/kunlik/sinov`);
      setNatija(r.yuborildi ? { ok: true, matn: t('Yuborildi — Telegram’ni tekshiring.') } : { ok: false, matn: t(r.sabab ?? 'Yuborilmadi') });
    } catch (e) {
      setNatija({ ok: false, matn: e instanceof ApiError ? t(e.message) : String(e) });
    } finally {
      setBand(false);
    }
  };
  return (
    <section className="card ci-blok">
      <h2>{t('Kunlik hisobot (Telegram)')}</h2>
      <p className="lh-izoh">{t('Har kuni rahbarga: yangi lidlar, probniylar, to‘lovlar, operatorlar va sotuvchilar reytingi, kechikkan qayta aloqalar. Manzil — Sozlamalar → Bildirishnomalardagi «Kunlik hisobot» kanali.')}</p>
      <div className="lh-qator-forma">
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={k.yoqilgan} onChange={(e) => void saqla(e.target.checked)} /> {t('Yoqilgan')}
        </label>
        <label>
          {t('Soat')}
          <input className="input" type="time" value={soat} onChange={(e) => setSoat(e.target.value)} onBlur={() => soat !== k.soat && void saqla(k.yoqilgan, soat)} />
        </label>
        <button type="button" className="btn ikkinchi" disabled={band} onClick={() => void sina()}>
          <Send aria-hidden="true" /> {t('Hozir yuborib ko‘rish')}
        </button>
      </div>
      {k.oxirgi && <p className="lh-izoh">{t('Oxirgi yuborilgan kun: {d}', { d: k.oxirgi })}</p>}
      {natija && <div className={natija.ok ? 'ok-qator' : 'xato-qator'}>{natija.matn}</div>}
    </section>
  );
}

function MetaReklama({ th, onOzgardi }: { th: TalimHolat; onOzgardi: () => Promise<void> }) {
  const { base } = useCrm();
  const t = useT();
  const m = th.sozlama.meta;
  const [akt, setAkt] = useState(m?.adAccountId ?? '');
  const [token, setToken] = useState('');
  const [band, setBand] = useState(false);
  const [xabar, setXabar] = useState<{ ok: boolean; matn: string } | null>(null);
  const saqla = async () => {
    setBand(true);
    setXabar(null);
    try {
      await api.patch(`${base}/talim/sozlama`, { adAccountId: akt.trim() || null });
      if (token.trim()) await api.put(`${base}/talim/meta-token`, { token: token.trim() });
      setToken('');
      await onOzgardi();
      setXabar({ ok: true, matn: t('Saqlandi') });
    } catch (e) {
      setXabar({ ok: false, matn: e instanceof ApiError ? t(e.message) : String(e) });
    } finally {
      setBand(false);
    }
  };
  const sinxron = async () => {
    setBand(true);
    setXabar(null);
    try {
      const r = await api.post<{ qatorlar: number; xato: string | null }>(`${base}/talim/meta-sinxron`, { kun: 30 });
      setXabar(r.xato ? { ok: false, matn: t(r.xato) } : { ok: true, matn: t('{n} ta qator olindi (oxirgi 30 kun)', { n: r.qatorlar }) });
      await onOzgardi();
    } catch (e) {
      setXabar({ ok: false, matn: e instanceof ApiError ? t(e.message) : String(e) });
    } finally {
      setBand(false);
    }
  };
  return (
    <section className="card ci-blok">
      <h2>{t('Meta reklama sarfi (avtomatik)')}</h2>
      <p className="lh-izoh">
        {t('Ads Manager → reklama hisobi ID si (act_…) va ads_read ruxsatli token (Business Settings → System users → Generate token). Sarf har 6 soatda kampaniya/adset/ad × kun bo‘yicha olinadi.')}
      </p>
      <div className="lh-qator-forma">
        <label>
          {t('Reklama hisobi ID')}
          <input className="input" value={akt} placeholder="act_1234567890" onChange={(e) => setAkt(e.target.value)} />
        </label>
        <label style={{ flex: '1 1 240px' }}>
          {t('Token')}
          <input className="input" type="password" autoComplete="off" value={token} placeholder={m?.tokenNiqobi ? t('Saqlangan: {h} — almashtirish uchun yangisini kiriting', { h: m.tokenNiqobi }) : 'EAA…'} onChange={(e) => setToken(e.target.value)} />
        </label>
        <button type="button" className="btn" disabled={band} onClick={() => void saqla()}>
          {t('Saqlash')}
        </button>
        <button type="button" className="btn ikkinchi" disabled={band || !m?.adAccountId || !m?.tokenNiqobi} onClick={() => void sinxron()}>
          <RefreshCw aria-hidden="true" /> {t('Hozir olish')}
        </button>
      </div>
      <div className="lh-holat-qator">
        {m?.oxirgiSinxron && (
          <span className={m.xato ? 'xato' : 'ok'}>
            {m.xato ? <XCircle aria-hidden="true" width={14} /> : <CheckCircle2 aria-hidden="true" width={14} />} {t('Oxirgi sinxron: {d}', { d: fmtSana(m.oxirgiSinxron) })}
          </span>
        )}
        {m?.xato && <span className="xato">{t(m.xato)}</span>}
        <span>{t('Valyuta: {v}', { v: th.sozlama.valyuta })}</span>
      </div>
      {xabar && <div className={xabar.ok ? 'ok-qator' : 'xato-qator'}>{xabar.matn}</div>}
    </section>
  );
}

interface SarfQator {
  id: string;
  day: string;
  campaignName: string | null;
  adsetName: string | null;
  adName: string | null;
  spend: number;
  currency: string;
  source: 'meta' | 'qolda';
}

function QoldaSarf({ valyuta }: { valyuta: string }) {
  const { base } = useCrm();
  const t = useT();
  const bugun = new Date().toISOString().slice(0, 10);
  const oyBoshi = `${bugun.slice(0, 8)}01`;
  const [davr, setDavr] = useState({ dan: oyBoshi, gacha: bugun });
  const [qatorlar, setQatorlar] = useState<SarfQator[]>([]);
  const [yangi, setYangi] = useState({ day: bugun, campaignName: '', adsetName: '', adName: '', spend: '' });
  const [xato, setXato] = useState<string | null>(null);
  const yukla = useCallback(async () => {
    const keyingi = new Date(`${davr.gacha}T00:00:00Z`);
    keyingi.setUTCDate(keyingi.getUTCDate() + 1);
    const r = await api.get<{ items: SarfQator[] }>(`${base}/talim/sarf?dan=${davr.dan}&gacha=${keyingi.toISOString().slice(0, 10)}`);
    setQatorlar(r.items);
  }, [base, davr]);
  useEffect(() => {
    void yukla();
  }, [yukla]);
  const qosh = async () => {
    setXato(null);
    try {
      await api.post(`${base}/talim/sarf`, {
        day: yangi.day,
        campaignName: yangi.campaignName,
        adsetName: yangi.adsetName || null,
        adName: yangi.adName || null,
        spend: Number(yangi.spend.replace(',', '.')),
      });
      setYangi({ ...yangi, adsetName: '', adName: '', spend: '' });
      await yukla();
    } catch (e) {
      setXato(e instanceof ApiError ? t(e.message) : String(e));
    }
  };
  const jami = qatorlar.reduce((a, x) => a + x.spend, 0);
  return (
    <section className="card ci-blok">
      <h2>{t('Reklama sarfi')}</h2>
      <p className="lh-izoh">{t('Meta’dan avtomatik kelmasa — qo‘lda kiriting. Kampaniya/reklama nomi lid kartasidagi nom bilan bir xil bo‘lsin (CPL va CAC shunga bog‘lanadi).')}</p>
      <div className="lh-qator-forma">
        <label>
          {t('Dan')}
          <input className="input" type="date" value={davr.dan} onChange={(e) => setDavr({ ...davr, dan: e.target.value })} />
        </label>
        <label>
          {t('Gacha')}
          <input className="input" type="date" value={davr.gacha} onChange={(e) => setDavr({ ...davr, gacha: e.target.value })} />
        </label>
        <span className="yordam">{t('Jami: {s}', { s: `${sonFmt(jami, 2)} ${valyuta}` })}</span>
      </div>
      <div className="lh-qator-forma">
        <label>
          {t('Kun')}
          <input className="input" type="date" value={yangi.day} onChange={(e) => setYangi({ ...yangi, day: e.target.value })} />
        </label>
        <label>
          {t('Kampaniya')}
          <input className="input" value={yangi.campaignName} onChange={(e) => setYangi({ ...yangi, campaignName: e.target.value })} />
        </label>
        <label>
          {t('Adset')}
          <input className="input" value={yangi.adsetName} onChange={(e) => setYangi({ ...yangi, adsetName: e.target.value })} />
        </label>
        <label>
          {t('Reklama (ad)')}
          <input className="input" value={yangi.adName} onChange={(e) => setYangi({ ...yangi, adName: e.target.value })} />
        </label>
        <label>
          {t('Summa ({v})', { v: valyuta })}
          <input className="input" inputMode="decimal" value={yangi.spend} onChange={(e) => setYangi({ ...yangi, spend: e.target.value })} style={{ width: 110 }} />
        </label>
        <button type="button" className="btn" disabled={!yangi.campaignName.trim() || !yangi.spend} onClick={() => void qosh()}>
          <Plus aria-hidden="true" /> {t('Qo‘shish')}
        </button>
      </div>
      {xato && <div className="xato-qator">{xato}</div>}
      {qatorlar.length > 0 && (
        <div className="lh-jadval-qobiq">
          <table className="lh-jadval">
            <thead>
              <tr>
                <th>{t('Kun')}</th>
                <th>{t('Kampaniya')}</th>
                <th>{t('Adset')}</th>
                <th>{t('Reklama (ad)')}</th>
                <th className="ong">{t('Sarf')}</th>
                <th>{t('Manba')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {qatorlar.map((x) => (
                <tr key={x.id}>
                  <td>{x.day}</td>
                  <td className="matn">{x.campaignName ?? '—'}</td>
                  <td className="matn">{x.adsetName ?? '—'}</td>
                  <td className="matn">{x.adName ?? '—'}</td>
                  <td className="ong">
                    {sonFmt(x.spend, 2)} {x.currency}
                  </td>
                  <td>{x.source === 'meta' ? 'Meta' : t('Qo‘lda')}</td>
                  <td>
                    {x.source === 'qolda' && (
                      <button
                        type="button"
                        className="btn ikkinchi kichik"
                        aria-label={t('O‘chirish')}
                        onClick={async () => {
                          if (!window.confirm(t('Bu sarf yozuvini o‘chirasizmi?'))) return;
                          await api.del(`${base}/talim/sarf/${x.id}`);
                          await yukla();
                        }}
                      >
                        <Trash2 aria-hidden="true" width={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
