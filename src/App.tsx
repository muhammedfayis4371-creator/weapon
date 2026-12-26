import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Crosshair,
  Settings as SettingsIcon,
} from 'lucide-react';
import { OverlayLabView } from './components/OverlayLabView';
import { JournalAuditView } from './components/JournalAuditView';
import { SettingsView } from './components/SettingsView';
import { WhatsAppConfirmModal } from './components/WhatsAppConfirmModal';
import { FloatingPipHud } from './components/FloatingPipHud';
import {
  loadAlertHistory,
  loadJournalEntries,
  loadSettings,
  saveAlertHistory,
  saveJournalEntries,
  saveSettings,
} from './services/storage';
import { analyzeChartWithGemini } from './services/geminiAnalysis';
import {
  computeAlertFingerprint,
  evaluateAlertGatekeeper,
} from './services/alertGatekeeper';
import { getCurrentSessionInfo } from './services/riskEngine';
import {
  buildWhatsAppCaption,
  fetchRelayStatus,
  sendTradeAlertViaRelay,
} from './services/whatsappRelay';
import {
  renderAlertScreenshot,
  type RenderedScreenshot,
} from './utils/renderAlertScreenshot';
import { createDemoAnalysisResult } from './utils/demoChart';
import type {
  ActiveTab,
  AlertHistoryEntry,
  AppSettings,
  InstrumentSymbol,
  LastDispatchedBanner,
  MarketAnalysisResult,
  Timeframe,
  TradeIdea,
  TradeJournalEntry,
  WhatsAppRelayStatus,
} from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overlay');
  const [journalSubTab, setJournalSubTab] = useState<'alerts' | 'journal'>('alerts');

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [alertHistory, setAlertHistory] = useState<AlertHistoryEntry[]>(() =>
    loadAlertHistory()
  );
  const [journalEntries, setJournalEntries] = useState<TradeJournalEntry[]>(() =>
    loadJournalEntries()
  );

  const [pair, setPair] = useState<InstrumentSymbol>('XAU/USD');
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [sourceImageDataUrl, setSourceImageDataUrl] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<MarketAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [relayStatus, setRelayStatus] = useState<WhatsAppRelayStatus>({
    reachable: false,
    configured: false,
    provider: 'checking...',
    hasRecipient: false,
    hasTemplateFallback: false,
    hasPublicMediaBase: false,
    relaySecretRequired: false,
    geminiServerConfigured: false,
    lastSentAt: null,
  });

  // Confirm modal state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmForceResend, setConfirmForceResend] = useState(false);
  const [confirmAlertId, setConfirmAlertId] = useState('');

  // Floating PiP HUD flash banner
  const [lastDispatched, setLastDispatched] = useState<LastDispatchedBanner | null>(null);
  const [flashActive, setFlashActive] = useState(false);

  // Live Screen Watch Mode state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [liveStreamActive, setLiveStreamActive] = useState(false);
  const [autoWatchEnabled, setAutoWatchEnabled] = useState(false);
  const [watchCountdownSec, setWatchCountdownSec] = useState(settings.watch.intervalMinutes * 60);
  const [watchStatusNote, setWatchStatusNote] = useState('');

  // Persist changes
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveAlertHistory(alertHistory), [alertHistory]);
  useEffect(() => saveJournalEntries(journalEntries), [journalEntries]);

  const refreshRelayStatus = useCallback(async () => {
    const status = await fetchRelayStatus(settings.relaySharedSecret);
    setRelayStatus(status);
  }, [settings.relaySharedSecret]);

  useEffect(() => {
    refreshRelayStatus();
    const timer = window.setInterval(refreshRelayStatus, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshRelayStatus]);

  // Attach MediaStream to preview video element whenever rendered
  useEffect(() => {
    if (liveStreamActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [liveStreamActive]);

  // Evaluate Gatekeeper continuously whenever analysis, settings, or alert history change
  const gatekeeper = useMemo(() => {
    if (!analysis) return null;
    return evaluateAlertGatekeeper({
      analysis,
      gatekeeperSettings: settings.gatekeeper,
      riskSettings: settings.risk,
      alertHistory,
    });
  }, [analysis, settings.gatekeeper, settings.risk, alertHistory]);

  const triggerHudFlash = useCallback((banner: LastDispatchedBanner) => {
    setLastDispatched(banner);
    setFlashActive(false);
    window.setTimeout(() => setFlashActive(true), 20);
    window.setTimeout(() => setFlashActive(false), 3200);
  }, []);

  const appendAlertHistory = useCallback((entry: AlertHistoryEntry) => {
    setAlertHistory((prev) => [entry, ...prev].slice(0, 80));
  }, []);

  const dispatchAlertToRelay = useCallback(
    async (params: {
      targetAnalysis: MarketAnalysisResult;
      updatedIdea: TradeIdea;
      rendered: RenderedScreenshot;
      caption: string;
      alertId: string;
      forceResend: boolean;
    }): Promise<{ ok: boolean; error: string | null }> => {
      const { targetAnalysis, updatedIdea, rendered, caption, alertId, forceResend } = params;
      const gk = evaluateAlertGatekeeper({
        analysis: targetAnalysis,
        tradeIdeaOverride: updatedIdea,
        gatekeeperSettings: settings.gatekeeper,
        riskSettings: settings.risk,
        alertHistory,
        forceResend,
      });

      const res = await sendTradeAlertViaRelay(
        {
          imageBase64: rendered.base64,
          mimeType: rendered.mimeType,
          caption,
          alertId,
          forceResend,
          tradePayload: {
            pair: targetAnalysis.pair,
            timeframe: targetAnalysis.timeframe,
            grade: targetAnalysis.confluenceGrade,
            confidence: targetAnalysis.confidence,
            action: updatedIdea.action,
            executionType: updatedIdea.executionType,
            entryPrice: updatedIdea.entryPrice,
            stopLossPrice: updatedIdea.stopLossPrice,
            tp1Price: updatedIdea.tp1Price,
            tp2Price: updatedIdea.tp2Price,
            rrTp1: gk.riskCalc?.rrTp1 ?? updatedIdea.estimatedRR_tp1 ?? null,
            rrTp2: gk.riskCalc?.rrTp2 ?? updatedIdea.estimatedRR_tp2 ?? null,
            lots: gk.riskCalc?.recommendedLots ?? null,
            dollarRisk: gk.riskCalc?.dollarRisk ?? null,
            slPips: gk.riskCalc?.slPips ?? null,
            priceSource: updatedIdea.priceSource,
            fingerprint: gk.fingerprint,
          },
        },
        settings.relaySharedSecret
      );

      appendAlertHistory({
        alertId,
        timestamp: res.sentAt || new Date().toISOString(),
        pair: targetAnalysis.pair,
        timeframe: targetAnalysis.timeframe,
        action: updatedIdea.action,
        executionType: updatedIdea.executionType,
        grade: targetAnalysis.confluenceGrade,
        confidence: targetAnalysis.confidence,
        fingerprint: gk.fingerprint,
        status: res.ok ? 'sent' : 'failed',
        reasonOrError: res.ok
          ? `Dispatched via ${relayStatus.provider}${
              res.usedTemplateFallback ? ' (template fallback)' : ''
            }`
          : res.error || 'Relay dispatch failed.',
        providerMessageId: res.providerMessageId,
        usedTemplateFallback: res.usedTemplateFallback,
        priceSource: updatedIdea.priceSource,
        entryPrice: updatedIdea.entryPrice,
        stopLossPrice: updatedIdea.stopLossPrice,
        tp1Price: updatedIdea.tp1Price,
        tp2Price: updatedIdea.tp2Price,
        rrTp2: gk.riskCalc?.rrTp2 ?? updatedIdea.estimatedRR_tp2 ?? null,
        lots: gk.riskCalc?.recommendedLots ?? null,
        dollarRisk: gk.riskCalc?.dollarRisk ?? null,
        slPips: gk.riskCalc?.slPips ?? null,
        caption,
        reasonSummary: updatedIdea.reasonSummary,
        invalidationReason: updatedIdea.invalidationReason,
        thumbnailDataUrl: rendered.thumbnailDataUrl,
      });

      if (res.ok) {
        // Also update the active analysis priceSource if user confirmed manually
        setAnalysis((prev) =>
          prev && prev.id === targetAnalysis.id
            ? { ...prev, tradeIdea: { ...updatedIdea } }
            : prev
        );
        triggerHudFlash({
          pair: targetAnalysis.pair,
          timeframe: targetAnalysis.timeframe,
          action: updatedIdea.action,
          sentAt: res.sentAt || new Date().toISOString(),
          alertId,
        });
        refreshRelayStatus();
      }

      return { ok: res.ok, error: res.error };
    },
    [
      alertHistory,
      appendAlertHistory,
      refreshRelayStatus,
      relayStatus.provider,
      settings.gatekeeper,
      settings.relaySharedSecret,
      settings.risk,
      triggerHudFlash,
    ]
  );

  // Route freshly produced analysis according to Delivery Mode + Gatekeeper
  const handlePostAnalysisRouting = useCallback(
    async (result: MarketAnalysisResult) => {
      const gk = evaluateAlertGatekeeper({
        analysis: result,
        gatekeeperSettings: settings.gatekeeper,
        riskSettings: settings.risk,
        alertHistory,
      });

      if (settings.deliveryMode === 'off') return;

      if (!gk.eligible) {
        // Log blocked setup cleanly to Alert History Log
        const rendered = await renderAlertScreenshot({
          analysis: result,
          riskCalc: gk.riskCalc,
          visibility: settings.overlayVisibility,
        }).catch(() => null);

        appendAlertHistory({
          alertId: result.id,
          timestamp: new Date().toISOString(),
          pair: result.pair,
          timeframe: result.timeframe,
          action: result.tradeIdea.action,
          executionType: result.tradeIdea.executionType,
          grade: result.confluenceGrade,
          confidence: result.confidence,
          fingerprint: gk.fingerprint,
          status: 'blocked',
          reasonOrError: gk.blockingReasons.join(' • '),
          priceSource: result.tradeIdea.priceSource,
          entryPrice: result.tradeIdea.entryPrice,
          stopLossPrice: result.tradeIdea.stopLossPrice,
          tp1Price: result.tradeIdea.tp1Price,
          tp2Price: result.tradeIdea.tp2Price,
          rrTp2: gk.riskCalc?.rrTp2 ?? result.tradeIdea.estimatedRR_tp2 ?? null,
          lots: gk.riskCalc?.recommendedLots ?? null,
          dollarRisk: gk.riskCalc?.dollarRisk ?? null,
          slPips: gk.riskCalc?.slPips ?? null,
          caption: '',
          reasonSummary: result.tradeIdea.reasonSummary,
          invalidationReason: result.tradeIdea.invalidationReason,
          thumbnailDataUrl: rendered?.thumbnailDataUrl || '',
        });
        return;
      }

      if (settings.deliveryMode === 'review') {
        setConfirmAlertId(result.id);
        setConfirmForceResend(false);
        setConfirmOpen(true);
        return;
      }

      // Auto-Send Qualified Setups mode
      const rendered = await renderAlertScreenshot({
        analysis: result,
        riskCalc: gk.riskCalc,
        visibility: settings.overlayVisibility,
      });
      const caption = buildWhatsAppCaption({
        analysis: result,
        tradeIdea: result.tradeIdea,
        riskCalc: gk.riskCalc,
        alertId: result.id,
      });
      await dispatchAlertToRelay({
        targetAnalysis: result,
        updatedIdea: result.tradeIdea,
        rendered,
        caption,
        alertId: result.id,
        forceResend: false,
      });
    },
    [
      alertHistory,
      appendAlertHistory,
      dispatchAlertToRelay,
      settings.deliveryMode,
      settings.gatekeeper,
      settings.overlayVisibility,
      settings.risk,
    ]
  );

  const handleRunAnalysis = useCallback(
    async (overrideDataUrl?: string) => {
      const targetImg = overrideDataUrl || sourceImageDataUrl;
      if (!targetImg) return;
      setIsAnalyzing(true);
      setAnalysisError(null);
      try {
        const result = await analyzeChartWithGemini({
          imageDataUrl: targetImg,
          pair,
          timeframe,
          preferServerProxy: relayStatus.geminiServerConfigured,
          relaySharedSecret: settings.relaySharedSecret,
          localApiKey: settings.geminiApiKeyLocal,
          model: settings.geminiModel,
        });
        setAnalysis(result);
        await handlePostAnalysisRouting(result);
      } catch (err) {
        setAnalysisError(err instanceof Error ? err.message : 'Chart analysis failed.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      handlePostAnalysisRouting,
      pair,
      relayStatus.geminiServerConfigured,
      settings.geminiApiKeyLocal,
      settings.geminiModel,
      settings.relaySharedSecret,
      sourceImageDataUrl,
      timeframe,
    ]
  );

  const handleLoadDemoSetup = useCallback(async () => {
    setAnalysisError(null);
    const demo = createDemoAnalysisResult(pair, timeframe);
    setSourceImageDataUrl(demo.sourceImageDataUrl);
    setAnalysis(demo);
    // Keep safe UX: route demo setup through Review modal only if user clicks or mode is review
    // Actually let's check Gatekeeper immediately and pop modal in review mode so the workflow shines!
    if (settings.deliveryMode === 'review') {
      const gk = evaluateAlertGatekeeper({
        analysis: demo,
        gatekeeperSettings: settings.gatekeeper,
        riskSettings: settings.risk,
        alertHistory,
      });
      if (gk.eligible) {
        setConfirmAlertId(demo.id);
        setConfirmForceResend(false);
        setConfirmOpen(true);
      }
    }
  }, [alertHistory, pair, settings.deliveryMode, settings.gatekeeper, settings.risk, timeframe]);

  const handleOpenConfirmModal = useCallback(
    (forceResend = false) => {
      if (!analysis) return;
      const baseId = forceResend ? `${analysis.id}-R${Date.now().toString(36).slice(-3).toUpperCase()}` : analysis.id;
      setConfirmAlertId(baseId);
      setConfirmForceResend(forceResend);
      setConfirmOpen(true);
    },
    [analysis]
  );

  // Live Screen Capture (getDisplayMedia)
  const stopScreenCapture = useCallback(() => {
    setAutoWatchEnabled(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLiveStreamActive(false);
    setWatchStatusNote('');
  }, []);

  const startScreenCapture = useCallback(async () => {
    setAnalysisError(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 5 },
        audio: false,
      });
      streamRef.current = stream;
      setLiveStreamActive(true);
      setAutoWatchEnabled(false); // Safe default OFF
      setWatchCountdownSec(settings.watch.intervalMinutes * 60);
      setWatchStatusNote('Stream ready. Enable Auto-Scan Watch or click Scan Now.');

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => stopScreenCapture();
      }
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Screen capture permission denied or unsupported.'
      );
    }
  }, [settings.watch.intervalMinutes, stopScreenCapture]);

  const captureFrameAndAnalyze = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !liveStreamActive || video.videoWidth === 0) {
      setWatchStatusNote('Waiting for video frame dimensions...');
      return;
    }
    const session = getCurrentSessionInfo();
    if (settings.gatekeeper.pauseDuringNewsBlackout && settings.risk.newsBlackoutActive) {
      setWatchStatusNote('Scan paused — High-Impact News Blackout active.');
      return;
    }
    if (settings.gatekeeper.pauseDuringAsianChop && session.isAsianChop) {
      setWatchStatusNote(`Scan paused — ${session.name}.`);
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frameUrl = canvas.toDataURL('image/png');
    setSourceImageDataUrl(frameUrl);
    setWatchStatusNote(`Captured frame at ${new Date().toLocaleTimeString()} — analyzing...`);
    await handleRunAnalysis(frameUrl);
    setWatchStatusNote(`Last scan completed at ${new Date().toLocaleTimeString()}.`);
  }, [
    handleRunAnalysis,
    liveStreamActive,
    settings.gatekeeper.pauseDuringAsianChop,
    settings.gatekeeper.pauseDuringNewsBlackout,
    settings.risk.newsBlackoutActive,
  ]);

  // Reset countdown when interval changes
  useEffect(() => {
    setWatchCountdownSec(settings.watch.intervalMinutes * 60);
  }, [settings.watch.intervalMinutes]);

  // Countdown tick for Auto-Scan Watch mode
  useEffect(() => {
    if (!liveStreamActive || !autoWatchEnabled) return;
    const id = window.setInterval(() => {
      setWatchCountdownSec((prev) => {
        if (prev <= 1) {
          void captureFrameAndAnalyze();
          return settings.watch.intervalMinutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [liveStreamActive, autoWatchEnabled, settings.watch.intervalMinutes, captureFrameAndAnalyze]);

  // Promote alert to Trade Journal
  const handlePromoteToJournal = useCallback((entry: AlertHistoryEntry) => {
    const journalId = `JRN-${Date.now().toString(36).toUpperCase()}`;
    const newTrade: TradeJournalEntry = {
      id: journalId,
      createdAt: new Date().toISOString(),
      sourceAlertId: entry.alertId,
      pair: entry.pair,
      timeframe: entry.timeframe,
      action: entry.action,
      executionType: entry.executionType,
      grade: entry.grade,
      confidence: entry.confidence,
      entryPrice: entry.entryPrice,
      stopLossPrice: entry.stopLossPrice,
      tp1Price: entry.tp1Price,
      tp2Price: entry.tp2Price,
      lots: entry.lots,
      dollarRisk: entry.dollarRisk,
      rrTp2: entry.rrTp2,
      priceSource: entry.priceSource,
      outcome: 'OPEN',
      pnlUsd: null,
      notes: entry.reasonSummary.join(' | '),
      thumbnailDataUrl: entry.thumbnailDataUrl,
    };

    setJournalEntries((prev) => [newTrade, ...prev]);
    setAlertHistory((prev) =>
      prev.map((a) =>
        a.alertId === entry.alertId && a.timestamp === entry.timestamp
          ? { ...a, promotedToJournalId: journalId }
          : a
      )
    );
  }, []);

  const handleUpdateJournalEntry = useCallback(
    (id: string, patch: Partial<TradeJournalEntry>) => {
      setJournalEntries((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
      );
    },
    []
  );

  const handleDeleteJournalEntry = useCallback((id: string) => {
    setJournalEntries((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const session = getCurrentSessionInfo();
  const activeFingerprint = analysis
    ? computeAlertFingerprint(
        analysis.pair,
        analysis.timeframe,
        analysis.tradeIdea.action,
        analysis.tradeIdea.entryPrice
      )
    : null;

  return (
    <div className="min-h-screen bg-obsidian-950 text-slate-100 pb-20">
      {/* Top App Header */}
      <header className="sticky top-0 z-30 border-b border-obsidian-700 bg-obsidian-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-slate-100 md:text-base">
                Daily Market Analysis Overlay
              </h1>
              <p className="font-mono text-[10.5px] text-slate-400">
                WhatsApp Trade Alert Pipeline · {session.utcText} / {session.istText}
                {activeFingerprint ? ` · ${activeFingerprint}` : ''}
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-xl border border-obsidian-700 bg-obsidian-900 p-1">
            {(
              [
                { id: 'overlay', label: 'Overlay Lab', icon: Crosshair },
                { id: 'journal', label: 'Journal & Audit', icon: BookOpen },
                { id: 'settings', label: 'Settings', icon: SettingsIcon },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === tab.id
                      ? 'bg-emerald-500 text-obsidian-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.id === 'journal' && alertHistory.length > 0 && (
                    <span className="ml-0.5 rounded-full bg-black/20 px-1.5 py-0.2 font-mono text-[10px]">
                      {alertHistory.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1600px] px-4 py-4">
        {activeTab === 'overlay' && (
          <OverlayLabView
            settings={settings}
            onUpdateSettings={setSettings}
            pair={pair}
            setPair={setPair}
            timeframe={timeframe}
            setTimeframe={setTimeframe}
            analysis={analysis}
            gatekeeper={gatekeeper}
            sourceImageDataUrl={sourceImageDataUrl}
            isAnalyzing={isAnalyzing}
            analysisError={analysisError}
            onImageLoaded={(dataUrl) => {
              setSourceImageDataUrl(dataUrl);
              setAnalysis(null);
              setAnalysisError(null);
            }}
            onRunAnalysis={handleRunAnalysis}
            onLoadDemoSetup={handleLoadDemoSetup}
            onOpenConfirmModal={handleOpenConfirmModal}
            liveStreamActive={liveStreamActive}
            autoWatchEnabled={autoWatchEnabled}
            watchCountdownSec={watchCountdownSec}
            watchStatusNote={watchStatusNote}
            videoRef={videoRef}
            onStartScreenCapture={startScreenCapture}
            onStopScreenCapture={stopScreenCapture}
            onToggleAutoWatch={setAutoWatchEnabled}
            onCaptureAndAnalyzeNow={captureFrameAndAnalyze}
          />
        )}

        {activeTab === 'journal' && (
          <JournalAuditView
            alertHistory={alertHistory}
            journalEntries={journalEntries}
            onPromoteToJournal={handlePromoteToJournal}
            onUpdateJournalEntry={handleUpdateJournalEntry}
            onDeleteJournalEntry={handleDeleteJournalEntry}
            onClearAlertHistory={() => setAlertHistory([])}
            defaultSubTab={journalSubTab}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={setSettings}
            relayStatus={relayStatus}
            onRefreshRelayStatus={refreshRelayStatus}
          />
        )}
      </main>

      {/* Pre-Send Confirmation Modal */}
      {analysis && (
        <WhatsAppConfirmModal
          open={confirmOpen}
          analysis={analysis}
          alertId={confirmAlertId || analysis.id}
          forceResend={confirmForceResend}
          riskSettings={settings.risk}
          overlayVisibility={settings.overlayVisibility}
          relayConfigured={relayStatus.configured}
          onCancel={() => setConfirmOpen(false)}
          onSend={({ updatedIdea, rendered, caption, alertId, forceResend }) =>
            dispatchAlertToRelay({
              targetAnalysis: analysis,
              updatedIdea,
              rendered,
              caption,
              alertId,
              forceResend,
            })
          }
        />
      )}

      {/* Floating PiP HUD Badge */}
      <FloatingPipHud
        deliveryMode={settings.deliveryMode}
        relayConnected={relayStatus.reachable}
        isWatching={liveStreamActive && autoWatchEnabled}
        lastDispatched={lastDispatched}
        flashActive={flashActive}
        onClickHistory={() => {
          setJournalSubTab('alerts');
          setActiveTab('journal');
        }}
      />
    </div>
  );
}

export default App;
