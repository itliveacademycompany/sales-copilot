import { AlertTriangle, ChevronRight, FileSpreadsheet, Route, UserX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../../api';
import { xlsxYukla, type Katak } from '../../../components/qongiroq/eksport';
import { useCrm } from '../../../crm/malumot';
import { CJM_QADAMLARI, filtrQs, foizFmt, sonFmt, type CjmTuri, type Filtr, type MijozYoli as Yol } from '../../../crm/talim';
import { useT } from '../../../i18n';
import { useDrill } from './umumiy';

/**
 * MIJOZ YO'LI (CJM) — lid tushganidan to'lovgacha bitta ekranda:
 * har qadamda nechta yetdi, nechtasi keyingisiga o'tdi, nechtasi shu yerda
 * turibdi (qotib qolgan) va nechtasi shu yerda YO'QOTILDI — kimning qo'lida
 * va nega. Har qadamda: yetdi = o'tdi + turibdi + yo'qotildi + to'ladi.
 */
export function MijozYoliBolimi({ filtr }: { filtr: Filtr }) {
  const { base } = useCrm();
  const t = useT();
  const { och, nomlar } = useDrill();
  const [y, setY] = useState<Yol | null>(null);
  const [xato, setXato] = useState<string | null>(null);
  const qs = filtrQs(filtr);
  useEffect(() => {
    if (filtr.davr === 'ixtiyoriy' && (!filtr.dan || !filtr.gacha)) return;
    let bekor = false;
    api
      .get<Yol>(`${base}/talim/cjm?${qs}`)
      .then((r) => {
        if (!bekor) {
          setY(r);
          setXato(null);
        }
      })
      .catch((e: unknown) => !bekor && setXato(e instanceof ApiError ? t(e.message) : String(e)));
    return () => {
      bekor = true;
    };
  }, [base, qs, filtr.davr, filtr.dan, filtr.gacha, t]);

  const qadamNomi = (q: number) => t(CJM_QADAMLARI.find((x) => x.tartib === q)?.nomi ?? String(q));
  const ochCjm = (sarlavha: string, qadam: number, tur: CjmTuri, extra: { seat?: string | null; sabab?: string | null } = {}) =>
    och(sarlavha, { metrika: 'lid', cjm: { qadam, tur, ...extra } });

  // Kim × qadam matritsasi
  const kimlar = useMemo(() => {
    if (!y) return [];
    const m = new Map<string, { seatId: string | null; yoqotildi: number; qotgan: number; turibdi: number }>();
    for (const x of y.kim) {
      const kalit = x.seatId ?? '—';
      const v = m.get(kalit) ?? { seatId: x.seatId, yoqotildi: 0, qotgan: 0, turibdi: 0 };
      v.yoqotildi += x.yoqotildi;
      v.qotgan += x.qotgan;
      v.turibdi += x.turibdi;
      m.set(kalit, v);
    }
    return [...m.values()].sort((a, b) => b.yoqotildi + b.qotgan - (a.yoqotildi + a.qotgan));
  }, [y]);
  const katak = (seatId: string | null, qadam: number) => y?.kim.find((x) => x.seatId === seatId && x.qadam === qadam);

  if (xato) return <div className="card xato-qator">{xato}</div>;
  if (!y) return <div className="card yuklanmoqda">{t('Yuklanmoqda…')}</div>;
  const birinchi = y.qadamlar[0]?.yetdi ?? 0;

  const eksport = () => {
    const sar = [t('Xodim'), ...CJM_QADAMLARI.map((q) => `${q.tartib}. ${t(q.nomi)} — ${t("yo'qotdi")}`), ...CJM_QADAMLARI.map((q) => `${q.tartib}. ${t(q.nomi)} — ${t('qotgan')}`)];
    const rows: Katak[][] = kimlar.map((k) => [
      nomlar.seat(k.seatId),
      ...CJM_QADAMLARI.map((q) => katak(k.seatId, q.tartib)?.yoqotildi ?? 0),
      ...CJM_QADAMLARI.map((q) => katak(k.seatId, q.tartib)?.qotgan ?? 0),
    ]);
    xlsxYukla(`${t('Mijoz yo‘li — kim qayerda yo‘qotyapti')}.xlsx`, sar, rows);
  };

  return (
    <>
      <section className="card ci-blok">
        <div className="ci-blok-bosh">
          <h2>
            <Route aria-hidden="true" /> {t("Mijoz yo'li (CJM)")}
          </h2>
          <p className="lh-izoh">
            {t('Davrda tushgan {n} ta lid qayerga yetdi, qayerda qotdi va qayerda yo‘qotildi. Qotgan — {k} kundan ko‘p bir joyda turgan yoki qayta aloqa muddati o‘tgan ochiq lid.', { n: birinchi, k: y.qotishKun })}
          </p>
        </div>
        <div className="lh-cjm-yol">
          {y.qadamlar.map((q, i) => {
            const meta = CJM_QADAMLARI.find((x) => x.tartib === q.qadam)!;
            const jami = Math.max(1, q.yetdi);
            const belgilar = [q.qadam === y.engKopYoqotish ? t("Eng ko'p yo'qotish") : null, q.qadam === y.engKopQotgan ? t("Eng ko'p qotgan") : null].filter(Boolean);
            return (
              <div key={q.qadam} className="lh-cjm-qadam-qobiq">
                <div className={`lh-cjm-qadam${belgilar.length ? ' diqqat' : ''}`}>
                  <div className="lh-cjm-bosh">
                    <span className="lh-cjm-raqam">{q.qadam}</span>
                    <span className="lh-cjm-nom">{t(meta.nomi)}</span>
                  </div>
                  {meta.egasi && <span className="lh-cjm-egasi">{t(meta.egasi)}</span>}
                  {belgilar.map((b) => (
                    <span key={b} className="lh-cjm-ogoh">
                      <AlertTriangle aria-hidden="true" width={12} /> {b}
                    </span>
                  ))}
                  <button type="button" className="lh-cjm-yetdi" disabled={!q.yetdi} onClick={() => ochCjm(`${qadamNomi(q.qadam)} — ${t('yetib kelganlar')}`, q.qadam, 'yetdi')}>
                    {sonFmt(q.yetdi)}
                    <small>{birinchi ? foizFmt(Math.round((q.yetdi / birinchi) * 1000) / 10) : ''}</small>
                  </button>
                  <div className="lh-cjm-tasma" aria-hidden="true">
                    <span className="otdi" style={{ width: `${((q.qadam === 8 ? q.yutdi : q.otdi) / jami) * 100}%` }} />
                    <span className="turibdi" style={{ width: `${((q.turibdi - q.qotgan) / jami) * 100}%` }} />
                    <span className="qotgan" style={{ width: `${(q.qotgan / jami) * 100}%` }} />
                    <span className="yoqotildi" style={{ width: `${(q.yoqotildi / jami) * 100}%` }} />
                  </div>
                  <dl className="lh-cjm-qator">
                    {q.qadam < 8 ? (
                      <div className="otdi">
                        <dt>{t("O'tdi")}</dt>
                        <dd>
                          <Mini v={q.otdi} on={() => ochCjm(`${qadamNomi(q.qadam)} — ${t("keyingisiga o'tganlar")}`, q.qadam, 'otdi')} />
                          <small>{foizFmt(q.otishFoizi)}</small>
                        </dd>
                      </div>
                    ) : (
                      <div className="otdi">
                        <dt>{t("To'ladi")}</dt>
                        <dd>
                          <Mini v={q.yutdi} on={() => ochCjm(qadamNomi(q.qadam), q.qadam, 'yutdi')} />
                        </dd>
                      </div>
                    )}
                    <div className="turibdi">
                      <dt>{t('Turibdi')}</dt>
                      <dd>
                        <Mini v={q.turibdi} on={() => ochCjm(`${qadamNomi(q.qadam)} — ${t('shu yerda turibdi')}`, q.qadam, 'turibdi')} />
                        {q.turibdiKun !== null && <small>{t('o‘rt. {n} kun', { n: q.turibdiKun })}</small>}
                      </dd>
                    </div>
                    <div className="qotgan">
                      <dt>{t('Qotgan')}</dt>
                      <dd>
                        <Mini v={q.qotgan} on={() => ochCjm(`${qadamNomi(q.qadam)} — ${t('qotib qolganlar')}`, q.qadam, 'qotgan')} />
                      </dd>
                    </div>
                    <div className="yoqotildi">
                      <dt>{t("Yo'qotildi")}</dt>
                      <dd>
                        <Mini v={q.yoqotildi} on={() => ochCjm(`${qadamNomi(q.qadam)} — ${t("yo'qotilganlar")}`, q.qadam, 'yoqotildi')} />
                        {q.yoqotildi > 0 && (
                          <small>
                            {t('rad {a} · sifatsiz {b}', { a: q.rad, b: q.sifatsiz })}
                          </small>
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
                {i < y.qadamlar.length - 1 && (
                  <div className="lh-cjm-strelka" aria-hidden="true">
                    <ChevronRight />
                    <small>{foizFmt(q.otishFoizi)}</small>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="lh-cjm-legenda" aria-hidden="true">
          <span className="otdi">{t("O'tdi / to'ladi")}</span>
          <span className="turibdi">{t('Turibdi')}</span>
          <span className="qotgan">{t('Qotgan')}</span>
          <span className="yoqotildi">{t("Yo'qotildi")}</span>
        </div>
      </section>

      <section className="card ci-blok">
        <div className="ci-blok-bosh">
          <h2>
            <UserX aria-hidden="true" /> {t('Kim qayerda yo‘qotyapti')}
          </h2>
          {kimlar.length > 0 && (
            <button type="button" className="btn ikkinchi kichik" onClick={eksport}>
              <FileSpreadsheet aria-hidden="true" /> Excel
            </button>
          )}
        </div>
        <p className="lh-izoh">{t("Yo'qotish — lid rad/sifatsizga o'tgan paytda kimning qo'lida bo'lgani; qotgan — hozir kimning qo'lida turgani. Katakda: yo'qotdi / qotgan.")}</p>
        {kimlar.length === 0 ? (
          <p className="lh-izoh">{t('Bu davrda yo‘qotilgan yoki qotgan lid yo‘q.')}</p>
        ) : (
          <div className="lh-jadval-qobiq">
            <table className="lh-jadval lh-cjm-matritsa">
              <thead>
                <tr>
                  <th>{t('Xodim')}</th>
                  {CJM_QADAMLARI.filter((q) => q.tartib < 8).map((q) => (
                    <th key={q.tartib} className="ong" title={t(q.nomi)}>
                      {q.tartib}. {t(q.nomi)}
                    </th>
                  ))}
                  <th className="ong">{t('Jami')}</th>
                </tr>
              </thead>
              <tbody>
                {kimlar.map((k) => (
                  <tr key={k.seatId ?? '—'}>
                    <td className="matn">{nomlar.seat(k.seatId)}</td>
                    {CJM_QADAMLARI.filter((q) => q.tartib < 8).map((q) => {
                      const c = katak(k.seatId, q.tartib);
                      return (
                        <td key={q.tartib} className="ong">
                          <span className="lh-cjm-juft">
                            <Mini v={c?.yoqotildi ?? 0} cls="yoq" on={() => ochCjm(`${nomlar.seat(k.seatId)} — ${qadamNomi(q.tartib)} — ${t("yo'qotgan")}`, q.tartib, 'yoqotildi', { seat: k.seatId })} />
                            <span className="lh-cjm-ajr">/</span>
                            <Mini v={c?.qotgan ?? 0} cls="qot" on={() => ochCjm(`${nomlar.seat(k.seatId)} — ${qadamNomi(q.tartib)} — ${t('qotgan')}`, q.tartib, 'qotgan', { seat: k.seatId })} />
                          </span>
                        </td>
                      );
                    })}
                    <td className="ong">
                      <b>
                        {k.yoqotildi} / {k.qotgan}
                      </b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card ci-blok">
        <h2>{t("Nega yo'qotilyapti")}</h2>
        {y.sabablar.length === 0 && y.etirozlar.length === 0 ? (
          <p className="lh-izoh">{t('Yo‘qotish yo‘q.')}</p>
        ) : (
          <div className="lh-cjm-sabablar">
            {CJM_QADAMLARI.map((q) => {
              const s = y.sabablar.filter((x) => x.qadam === q.tartib);
              const e = y.etirozlar.filter((x) => x.qadam === q.tartib);
              if (!s.length && !e.length) return null;
              return (
                <div key={q.tartib} className="lh-cjm-sabab-blok">
                  <b>
                    {q.tartib}. {t(q.nomi)}
                  </b>
                  {s.map((x) => (
                    <button key={x.sabab ?? '—'} type="button" className="lh-cjm-sabab" onClick={() => ochCjm(`${qadamNomi(q.tartib)} — ${x.sabab ?? t('Sabab ko‘rsatilmagan')}`, q.tartib, 'yoqotildi', { sabab: x.sabab })}>
                      <span>{x.sabab ?? t('Sabab ko‘rsatilmagan')}</span>
                      <b>{x.soni}</b>
                    </button>
                  ))}
                  {e.length > 0 && (
                    <span className="lh-izoh">
                      {t("E'tirozlar")}: {e.map((x) => `${nomlar.variant('etiroz', x.etiroz)} — ${x.soni}`).join(', ')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <p className="lh-izoh">{t('Sababni aniq ko‘rish uchun lidni «Rad qildi»ga o‘tkazganda rad sababini tanlang (CRM sozlamalarida majburiy qilsa bo‘ladi).')}</p>
      </section>
    </>
  );
}

function Mini({ v, on, cls }: { v: number; on: () => void; cls?: string }) {
  if (!v) return <span className={`lh-son nol ${cls ?? ''}`}>0</span>;
  return (
    <button type="button" className={`lh-son ${cls ?? ''}`} onClick={on}>
      {sonFmt(v)}
    </button>
  );
}
