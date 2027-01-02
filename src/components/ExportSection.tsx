import React, { useState } from 'react';
import Icon from './Icon';
import Switch from './Switch';
import { useTranslation } from '../contexts/LanguageContext';
import { DoseEvent, LabResult } from '../../logic';
import { Lock, Copy, Check, RotateCcw } from '../icons';
import { exportToCSV, exportToPDF } from '../services/export';
import { saveTextFile } from '../utils/native/saveFile';
import { toYmd } from '../utils/hrtStart';
import { SegmentedList } from '../ui/proto';
import { Icon as SpriteIcon } from '../ui/SvgDefs';

interface ExportSectionProps {
    events: DoseEvent[];
    labResults: LabResult[];
    weight: number;
    /** `legacy` writes the pre-2.3.0 shape — see `toLegacyExport`. */
    onExport: (encrypt: boolean, password?: string, legacy?: boolean) => Promise<string | null>;
    onQuickExport?: (legacy?: boolean) => void;
    /** Whether either mode has records; `events`/`labResults` are the active one only. */
    hasBackupData: () => boolean;
    compact?: boolean;
}

const ExportSection: React.FC<ExportSectionProps> = ({ events, labResults, weight, onExport, onQuickExport, hasBackupData, compact = false }) => {
    const { t, lang } = useTranslation();
    const [showEncrypted, setShowEncrypted] = useState(false);
    const [password, setPassword] = useState('');
    const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [jsonCopied, setJsonCopied] = useState(false);
    const [legacyCompat, setLegacyCompat] = useState(false);

    const hasData = events.length > 0 || labResults.length > 0;

    const handleJsonExport = async () => {
        await onExport(false, undefined, legacyCompat);
    };

    const handleEncryptedExport = async () => {
        const pw = await onExport(true, password || undefined, legacyCompat);
        if (pw) setGeneratedPassword(pw);
    };

    const handleCopyPassword = () => {
        if (!generatedPassword) return;
        navigator.clipboard.writeText(generatedPassword);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleCopyJson = () => {
        if (onQuickExport) {
            onQuickExport(legacyCompat);
            setJsonCopied(true);
            setTimeout(() => setJsonCopied(false), 2000);
        }
    };

    const handleCsvExport = () => {
        const csv = exportToCSV({ events, labResults, weight, lang, t });
        saveTextFile(
            `hrt-data-${toYmd(new Date())}.csv`,
            'text/csv;charset=utf-8;',
            csv,
        );
    };

    if (!hasData && !hasBackupData()) {
        return (
            <div className="card">
                <div className="empty">
                    <SpriteIcon id="db" />
                    <p style={{ marginTop: 8 }}>{t('drawer.empty_export')}</p>
                </div>
            </div>
        );
    }

    /** One export format: icon, label, description, and its own action. */
    const row = (icon: string, label: string, desc: string, action: React.ReactNode) => (
        <div className="li" style={{ alignItems: 'flex-start', cursor: 'default' }}>
            <span className="ic p"><SpriteIcon id={icon} /></span>
            <div className="t">
                <b>{label}</b>
                <span className="s" style={{ whiteSpace: 'normal' }}>{desc}</span>
            </div>
            {action}
        </div>
    );

    if (compact) {
        return (
            <div className="d-col data-export-compact-root" style={{ gap: 8 }}>
                <div className="data-export-compact-card">
                    <div className="data-export-compact-head">
                        <span className="ic p"><SpriteIcon id="db" /></span>
                        <div className="t" style={{ minWidth: 0 }}>
                            <b>JSON</b>
                            <span className="s" style={{ whiteSpace: 'normal', display: 'block', marginTop: 1 }}>
                                {lang === 'ko' ? '백업 파일로 저장하거나 클립보드에 복사합니다.' : t('drawer.save_hint')}
                            </span>
                        </div>
                    </div>
                    <div className="data-export-compact-actions">
                        <button type="button" onClick={handleJsonExport} className="btn t">
                            {lang === 'ko' ? '파일 저장' : t('export.btn_json')}
                        </button>
                        {onQuickExport ? (
                            <button type="button" onClick={handleCopyJson} className="btn t">
                                <Icon icon={jsonCopied ? Check : Copy} size={14} />
                                {jsonCopied ? t('export.copied') : t('btn.copy')}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => { setShowEncrypted(v => !v); setGeneratedPassword(null); }}
                                className="btn t"
                            >
                                {showEncrypted ? t('btn.cancel') : (lang === 'ko' ? '암호화' : t('export.btn_encrypted'))}
                            </button>
                        )}
                    </div>
                </div>

                {onQuickExport && (
                    <div className="data-export-compact-card data-export-encrypt-card">
                        <div className="data-export-compact-head">
                            <span className="ic p"><SpriteIcon id="shield" /></span>
                            <div className="t" style={{ flex: 1, minWidth: 0 }}>
                                <b>{`JSON (${t('export.encrypt_label')})`}</b>
                                <span className="s" style={{ whiteSpace: 'normal', display: 'block', marginTop: 1 }}>
                                    {lang === 'ko' ? '비밀번호로 보호해 백업합니다.' : t('export.encrypt_ask_desc')}
                                </span>
                            </div>
                        </div>
                        <div className="data-export-compact-actions data-export-compact-actions--single">
                            <button
                                type="button"
                                onClick={() => { setShowEncrypted(v => !v); setGeneratedPassword(null); }}
                                className="btn t"
                            >
                                {showEncrypted ? t('btn.cancel') : (lang === 'ko' ? '암호화' : t('export.btn_encrypted'))}
                            </button>
                        </div>
                    </div>
                )}

                {showEncrypted && (
                    <div className="card anim-in" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px' }}>
                        <label className="sub" htmlFor="export-password" style={{ margin: 0 }}>{t('export.password_placeholder')}</label>
                        <div style={{ position: 'relative' }}>
                            <input
                                id="export-password"
                                type="password"
                                name="export-encryption-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder={t('export.password_placeholder')}
                                className="fld"
                                style={{ width: '100%', paddingLeft: 40 }}
                                autoComplete="new-password"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                            />
                            <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', display: 'inline-flex', color: 'var(--var)' }}>
                                <Icon icon={Lock} size={15} />
                            </span>
                        </div>
                        <p className="sub" style={{ margin: 0, fontSize: 12 }}>{t('export.password_hint_random')}</p>
                        <button type="button" onClick={handleEncryptedExport} className="btn" style={{ minHeight: 38, height: 38 }}>
                            {t('export.btn_encrypted')}
                        </button>
                        {generatedPassword && (
                            <div className="list" style={{ marginTop: 2 }}>
                                <div className="li" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, cursor: 'default' }}>
                                    <b>{t('export.password_title')}</b>
                                    <span className="s" style={{ whiteSpace: 'normal' }}>{t('export.password_desc')}</span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg)', borderRadius: 12, padding: '8px 10px' }}>
                                        <span style={{ flex: 1, fontFamily: 'ui-monospace, monospace', fontSize: 12, wordBreak: 'break-all', userSelect: 'all' }}>
                                            {generatedPassword}
                                        </span>
                                        <button type="button" onClick={handleCopyPassword} aria-label={t('btn.copy')} className="btn x" style={{ minWidth: 0 }}>
                                            <Icon icon={copied ? Check : Copy} size={15} />
                                        </button>
                                    </div>
                                    <button type="button" onClick={() => { setGeneratedPassword(null); setShowEncrypted(false); }} className="btn x" style={{ alignSelf: 'flex-end' }}>
                                        {t('btn.ok')}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="data-export-compact-card" style={{ padding: '10px 12px' }}>
                    <div className="data-export-compact-head" style={{ alignItems: 'center' }}>
                        <span className="ic"><Icon icon={RotateCcw} size={18} /></span>
                        <div className="t" style={{ flex: 1, minWidth: 0 }}>
                            <b style={{ fontSize: 14 }}>{t('export.legacy_compat')}</b>
                            <span className="s" style={{ whiteSpace: 'normal', display: 'block', marginTop: 1, fontSize: 12, lineHeight: 1.35 }}>
                                {lang === 'ko' ? '2.3.0 이전 버전용 JSON 호환 (CSV·PDF 제외)' : t('export.legacy_compat_desc')}
                            </span>
                        </div>
                        <Switch
                            checked={legacyCompat}
                            onChange={setLegacyCompat}
                            label={t('export.legacy_compat')}
                        />
                    </div>
                </div>

                {hasData && <div className="data-export-compact-grid">
                    <div className="data-export-compact-tile">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="ic p"><SpriteIcon id="db" /></span>
                            <b style={{ fontSize: 14 }}>CSV</b>
                        </div>
                        <span className="s" style={{ whiteSpace: 'normal', fontSize: 12, lineHeight: 1.35, color: 'var(--var)', flex: 1 }}>
                            {lang === 'ko' ? 'Excel 스프레드시트' : t('export.csv_desc')}
                        </span>
                        <button type="button" onClick={handleCsvExport} className="btn t">
                            {lang === 'ko' ? 'CSV 저장' : t('export.btn_csv')}
                        </button>
                    </div>
                    <div className="data-export-compact-tile">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="ic p"><SpriteIcon id="note" /></span>
                            <b style={{ fontSize: 14 }}>PDF</b>
                        </div>
                        <span className="s" style={{ whiteSpace: 'normal', fontSize: 12, lineHeight: 1.35, color: 'var(--var)', flex: 1 }}>
                            {lang === 'ko' ? '서식 보고서 문서' : t('export.pdf_desc')}
                        </span>
                        <button
                            type="button"
                            onClick={() => exportToPDF({ events, labResults, weight, lang, t })}
                            className="btn t"
                        >
                            {lang === 'ko' ? 'PDF 저장' : t('export.btn_pdf')}
                        </button>
                    </div>
                </div>}
            </div>
        );
    }

    return (
        <div className="d-col" style={{ gap: 12 }}>
            <SegmentedList>
                {row('db', 'JSON', t('drawer.save_hint'), (
                    <button type="button" onClick={handleJsonExport} className="btn t" style={{ minWidth: 72 }}>
                        {t('export.btn_json')}
                    </button>
                ))}
                {onQuickExport ? row('download', t('export.btn_copy_json'), t('export.copy_desc'), (
                    <button type="button" onClick={handleCopyJson} className="btn t" style={{ minWidth: 72 }}>
                        <Icon icon={jsonCopied ? Check : Copy} size={15} />
                        {jsonCopied ? t('export.copied') : t('btn.copy')}
                    </button>
                )) : null}
                {row('shield', `JSON (${t('export.encrypt_label')})`, t('export.encrypt_ask_desc'), (
                    <button
                        type="button"
                        onClick={() => { setShowEncrypted(v => !v); setGeneratedPassword(null); }}
                        className="btn t"
                        style={{ minWidth: 72 }}
                    >
                        {showEncrypted ? t('btn.cancel') : t('export.btn_encrypted')}
                    </button>
                ))}
                {/* Qualifies the JSON rows above, so it lives in the same list.
                    A switch is its own control — this row is not a button. */}
                <div className="li" style={{ cursor: 'default' }}>
                    <span className="ic"><Icon icon={RotateCcw} size={22} /></span>
                    <div className="t">
                        <b>{t('export.legacy_compat')}</b>
                        <span className="s" style={{ whiteSpace: 'normal' }}>{t('export.legacy_compat_desc')}</span>
                    </div>
                    <Switch
                        checked={legacyCompat}
                        onChange={setLegacyCompat}
                        label={t('export.legacy_compat')}
                    />
                </div>
            </SegmentedList>

            {showEncrypted && (
                <div className="card anim-in" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label className="sub" htmlFor="export-password" style={{ margin: 0 }}>{t('export.password_placeholder')}</label>
                    <div style={{ position: 'relative' }}>
                        <input
                            id="export-password"
                            type="password"
                            name="export-encryption-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t('export.password_placeholder')}
                            className="fld"
                            style={{ width: '100%', paddingLeft: 40 }}
                            autoComplete="new-password"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                        />
                        <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', display: 'inline-flex', color: 'var(--var)' }}>
                            <Icon icon={Lock} size={15} />
                        </span>
                    </div>
                    <p className="sub" style={{ margin: 0, fontSize: 12 }}>{t('export.password_hint_random')}</p>
                    <button type="button" onClick={handleEncryptedExport} className="btn">
                        {t('export.btn_encrypted')}
                    </button>

                    {generatedPassword && (
                        <div className="list" style={{ marginTop: 4 }}>
                            <div className="li" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, cursor: 'default' }}>
                                <b>{t('export.password_title')}</b>
                                <span className="s" style={{ whiteSpace: 'normal' }}>{t('export.password_desc')}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg)', borderRadius: 16, padding: '10px 12px' }}>
                                    <span style={{ flex: 1, fontFamily: 'ui-monospace, monospace', fontSize: 13, wordBreak: 'break-all', userSelect: 'all' }}>
                                        {generatedPassword}
                                    </span>
                                    <button type="button" onClick={handleCopyPassword} aria-label={t('btn.copy')} className="btn x" style={{ minWidth: 0 }}>
                                        <Icon icon={copied ? Check : Copy} size={15} />
                                    </button>
                                </div>
                                <button type="button" onClick={() => { setGeneratedPassword(null); setShowEncrypted(false); }} className="btn x" style={{ alignSelf: 'flex-end' }}>
                                    {t('btn.ok')}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {hasData && <SegmentedList>
                {row('db', 'CSV', t('export.csv_desc'), (
                    <button type="button" onClick={handleCsvExport} className="btn t" style={{ minWidth: 72 }}>
                        {t('export.btn_csv')}
                    </button>
                ))}
                {row('note', 'PDF', t('export.pdf_desc'), (
                    <button
                        type="button"
                        onClick={() => exportToPDF({ events, labResults, weight, lang, t })}
                        className="btn t"
                        style={{ minWidth: 72 }}
                    >
                        {t('export.btn_pdf')}
                    </button>
                ))}
            </SegmentedList>}
        </div>
    );
};

export default ExportSection;
