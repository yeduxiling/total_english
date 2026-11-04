import { useState } from 'react';
import SpeakButton from '../../components/SpeakButton/SpeakButton.js';
import { safeFetchJson } from '../../utils/api.js';
import { requestFormatText } from '../../utils/textFormatter.js';
import './SentenceAnalysisPage.css';

interface Chunk {
  label: string;
  text: string;
  explanation: string;
  level: number;
}

interface CollocationOrDifficulty {
  point: string;
  explanation: string;
}

interface AnalysisData {
  chunks: Chunk[];
  overallMeaning: string;
  collocationsAndDifficulties?: CollocationOrDifficulty[];
}

interface AnalysisResponse {
  sentence: string;
  analysis: AnalysisData;
  cached: boolean;
}

const SAMPLE_SENTENCES = [
  'Do not show PII in your screen recordings to avoid GDPR violations, unless instructed otherwise.',
  'Having finished the assignment before the deadline, she was able to enjoy her weekend without any stress.',
  'Although technology has made it easier to stay connected, it has also created a sense of isolation for many individuals.'
];

export default function SentenceAnalysisPage() {
  const [sentence, setSentence] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysisResult, setAnalysisResult] = useState<AnalysisResponse | null>(null);

  // 格式整理反馈提示状态（粘贴自动触发）
  const [formatFeedback, setFormatFeedback] = useState<{ message: string; type: 'success' | 'info' } | null>(null);

  // 收藏状态
  const [isSaved, setIsSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasteText = e.clipboardData.getData('text');
    if (!pasteText) return;

    e.preventDefault();
    const target = e.currentTarget;
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? 0;
    const currentVal = target.value;
    const res = await requestFormatText(pasteText);
    const next = currentVal.substring(0, start) + res.formatted + currentVal.substring(end);
    setSentence(next);
    if (res.hasChanges) {
      setFormatFeedback({ message: `已自动整理剪贴板中的 ${res.changeCount} 处格式问题`, type: 'success' });
      setTimeout(() => setFormatFeedback(null), 3500);
    }
    setTimeout(() => {
      target.setSelectionRange(start + res.formatted.length, start + res.formatted.length);
    }, 0);
  };

  const handleAnalyze = async (textToAnalyze?: string) => {
    const targetText = textToAnalyze !== undefined ? textToAnalyze : sentence;
    if (!targetText.trim()) return;

    setLoading(true);
    setError('');
    setAnalysisResult(null);
    setIsSaved(false);
    setSaveSuccessMsg('');

    try {
      // 提交前安全格式清洗
      const formatRes = await requestFormatText(targetText.trim());
      const cleanText = formatRes.formatted || targetText.trim();
      if (cleanText !== targetText) {
        setSentence(cleanText);
      }

      const data = await safeFetchJson<AnalysisResponse>('/api/sentences/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: cleanText }),
      });

      setAnalysisResult(data);
      setIsSaved(data.cached);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!analysisResult) return;
    setSaving(true);
    setSaveSuccessMsg('');

    try {
      await safeFetchJson('/api/sentences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sentence: analysisResult.sentence,
          source: 'analysis',
          analysisResult: analysisResult.analysis
        }),
      });

      setIsSaved(true);
      setSaveSuccessMsg('Sentence successfully added to collection!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const getBadgeColorClass = (label: string | undefined): string => {
    if (!label) return 'badge-secondary';
    const l = label.toLowerCase();
    if (
      l.includes('contrast') ||
      l.includes('concession') ||
      l.includes('prohibition') ||
      l.includes('negation') ||
      l.includes('avoid') ||
      l.includes('exception')
    ) {
      return 'badge-danger';
    }
    if (
      l.includes('core') ||
      l.includes('action') ||
      l.includes('subject') ||
      l.includes('predicate') ||
      l.includes('main')
    ) {
      return 'badge-primary';
    }
    if (
      l.includes('condition') ||
      l.includes('if') ||
      l.includes('unless') ||
      l.includes('hypothetical')
    ) {
      return 'badge-warning';
    }
    if (
      l.includes('purpose') ||
      l.includes('consequence') ||
      l.includes('result') ||
      l.includes('reason') ||
      l.includes('cause') ||
      l.includes('addition') ||
      l.includes('evaluative')
    ) {
      return 'badge-info';
    }
    if (
      l.includes('context') ||
      l.includes('location') ||
      l.includes('time') ||
      l.includes('place') ||
      l.includes('setting')
    ) {
      return 'badge-success';
    }
    return 'badge-secondary';
  };

  return (
    <div className="sentence-analysis-page">
      <div className="page-header">
        <h1 className="page-title">Sentence Analysis</h1>
        <p className="page-subtitle">Analyze structures and semantic chunks of complex sentences using AI.</p>
      </div>

      <div className="analysis-card">
        <div className="input-group">
          <div className="input-header-row">
            <label className="input-label" htmlFor="sentence-analysis-input">Sentence</label>
            {formatFeedback && (
              <span className={`format-feedback-badge ${formatFeedback.type}`}>
                {formatFeedback.message}
              </span>
            )}
          </div>
          <textarea
            id="sentence-analysis-input"
            className="sentence-textarea"
            placeholder="Enter an English sentence you want to analyze..."
            value={sentence}
            onChange={(e) => setSentence(e.target.value)}
            onPaste={handlePaste}
            disabled={loading}
          />
          
          <div className="action-row">
            <div className="sample-sentences">
              <span className="sample-label">💡 Try examples:</span>
              {SAMPLE_SENTENCES.map((s, idx) => (
                <button
                  key={idx}
                  className="sample-btn"
                  onClick={() => {
                    setSentence(s);
                    handleAnalyze(s);
                  }}
                  disabled={loading}
                >
                  Example {idx + 1}
                </button>
              ))}
            </div>

            <button
              className={`analyze-btn ${loading ? 'loading' : ''}`}
              onClick={() => handleAnalyze()}
              disabled={loading || !sentence.trim()}
            >
              {loading ? (
                <>
                  <span className="btn-spinner" />
                  Analyzing...
                </>
              ) : (
                'Analyze'
              )}
            </button>
          </div>
        </div>

        {error && <div className="error-alert">⚠️ {error}</div>}
      </div>

      {analysisResult && (
        <div className="result-container">
          <div className="result-card fade-in">
            <div className="result-card-header">
              <h2 className="result-card-title">1. Logical Chunking</h2>
              <SpeakButton text={analysisResult.sentence} size="md" />
            </div>

            <div className="chunk-list">
              {analysisResult.analysis.chunks.map((chunk, idx) => (
                <div 
                  key={idx} 
                  className={`chunk-item ${chunk.level > 0 ? 'sub-chunk' : ''}`}
                >
                  <div className="chunk-content">
                    <div className="chunk-top">
                      <span className={`chunk-badge ${getBadgeColorClass(chunk.label)}`}>
                        {chunk.label || 'ANALYSIS'}
                      </span>
                      <strong className="chunk-text">{chunk.text || '(Incomplete chunk text)'}</strong>
                    </div>
                    <p className="chunk-explanation">{chunk.explanation || '(No explanation provided)'}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="result-card fade-in delay-1">
            <h2 className="result-card-title">2. Overall Meaning</h2>
            <blockquote className="overall-meaning-quote">
              {analysisResult.analysis.overallMeaning || 'No overall meaning could be parsed. Please try analyzing again.'}
            </blockquote>
          </div>

          <div className="result-card fade-in delay-2">
            <h2 className="result-card-title">3. Common Collocations & Difficult Points</h2>
            <div className="collocation-list">
              {analysisResult.analysis.collocationsAndDifficulties && 
               analysisResult.analysis.collocationsAndDifficulties.length > 0 ? (
                analysisResult.analysis.collocationsAndDifficulties.map((item, idx) => (
                  <div key={idx} className="collocation-item">
                    <div className="collocation-point-row">
                      <span className="collocation-bullet">📌</span>
                      <strong className="collocation-point">{item.point}</strong>
                    </div>
                    <p className="collocation-explanation">{item.explanation}</p>
                  </div>
                ))
              ) : (
                <p className="no-collocations-placeholder">No common collocations or grammatical difficulties identified in this sentence.</p>
              )}
            </div>
          </div>

          <div className="result-card fade-in delay-3">
            <div className="save-action-bar">
              <div className="save-info">
                <h3 className="save-info-title">Keep this sentence?</h3>
                <p className="save-info-desc">Save it to review its chunking and collocations later.</p>
              </div>
              <div className="save-control">
                {isSaved ? (
                  <div className="saved-badge-new">
                    <span>✓ Saved to Collection</span>
                  </div>
                ) : (
                  <button
                    className="save-btn-new"
                    onClick={handleSave}
                    disabled={saving}
                  >
                    {saving ? 'Saving...' : 'Add to Collection'}
                  </button>
                )}
              </div>
            </div>
            {saveSuccessMsg && <p className="success-message-new">{saveSuccessMsg}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
