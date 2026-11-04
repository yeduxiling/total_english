import { useState } from 'react';
import SpeakButton from '../../components/SpeakButton/SpeakButton.js';
import SourceAutocomplete from '../../components/SourceAutocomplete.js';
import { safeFetchJson } from '../../utils/api.js';
import { requestFormatText } from '../../utils/textFormatter.js';
import './LookupPage.css';

interface LookupResult {
  word: string;
  phonetic: string;
  partOfSpeech: string;
  contextualMeaning: string;
  synonyms: string[];
  collocations: string[];
  matchedMeaningId: string | null;
}

interface SavedChunkData {
  meaning_id: string;
  word_id: number;
  word: string;
  phonetic: string;
  part_of_speech: string;
  contextual_meaning: string;
  synonyms: string[];
  collocations: string[];
  example_count: number;
  examples: { id: string; sentence: string; source: string | null; added_at: string }[];
}

interface SaveExampleResponse {
  id: string;
  message: string;
  isDuplicate: boolean;
  chunk: SavedChunkData | null;
}

interface LookupResponse {
  result: LookupResult;
  isExistingWord: boolean;
  existingWordId: number | null;
  rawResponse: string;
  isExistingExample?: boolean;
  existingChunk?: SavedChunkData | null;
  variants?: string[];
  source?: string;
}

export default function LookupPage() {
  const [word, setWord] = useState('');
  const [sentence, setSentence] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<LookupResponse | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  
  // Reroll states
  const [meaningVariants, setMeaningVariants] = useState<string[]>([]);
  const [currentVariantIndex, setCurrentVariantIndex] = useState(0);
  const [isRerolling, setIsRerolling] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedChunk, setSavedChunk] = useState<SavedChunkData | null>(null);
  const [saveDuplicate, setSaveDuplicate] = useState(false);
  const [sourceTag, setSourceTag] = useState('');
  const [isEditingSource, setIsEditingSource] = useState(true);

  // 格式整理反馈提示状态（粘贴自动触发）
  const [wordFeedback, setWordFeedback] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  const [sentenceFeedback, setSentenceFeedback] = useState<{ message: string; type: 'success' | 'info' } | null>(null);

  const handleWordPaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasteText = e.clipboardData.getData('text');
    if (pasteText && (/[a-z][A-Z]/.test(pasteText) || /[\u200B-\u200D\uFEFF\u00A0]/.test(pasteText) || /[\r\n]/.test(pasteText))) {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const currentVal = target.value;
      const res = await requestFormatText(pasteText);
      const next = currentVal.substring(0, start) + res.formatted + currentVal.substring(end);
      setWord(next);
      if (res.hasChanges) {
        setWordFeedback({ message: `已自动整理 ${res.changeCount} 处格式问题`, type: 'success' });
        setTimeout(() => setWordFeedback(null), 3500);
      }
      setTimeout(() => {
        target.setSelectionRange(start + res.formatted.length, start + res.formatted.length);
      }, 0);
    }
  };

  const handleSentencePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasteText = e.clipboardData.getData('text');
    if (pasteText && (/[\r\n]/.test(pasteText) || /-[ \t]*[\r\n]/.test(pasteText) || /[\u200B-\u200D\uFEFF\u00A0]/.test(pasteText) || /[a-z][A-Z]/.test(pasteText))) {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const currentVal = target.value;
      const res = await requestFormatText(pasteText);
      const next = currentVal.substring(0, start) + res.formatted + currentVal.substring(end);
      setSentence(next);
      if (res.hasChanges) {
        setSentenceFeedback({ message: `已自动整理剪贴板中的 ${res.changeCount} 处格式问题`, type: 'success' });
        setTimeout(() => setSentenceFeedback(null), 3500);
      }
      setTimeout(() => {
        target.setSelectionRange(start + res.formatted.length, start + res.formatted.length);
      }, 0);
    }
  };

  const handleLookup = async () => {
    if (!word.trim() || !sentence.trim()) return;
    setLoading(true);
    setError('');
    setResponse(null);
    setSaved(false);
    setSavedChunk(null);
    setSaveDuplicate(false);
    setSourceTag('');
    setIsEditingSource(true);

    try {
      // 提交前安全格式清洗
      const cleanWordRes = await requestFormatText(word);
      const cleanSentenceRes = await requestFormatText(sentence);
      const targetWord = cleanWordRes.formatted || word.trim();
      const targetSentence = cleanSentenceRes.formatted || sentence.trim();
      if (cleanWordRes.hasChanges) setWord(targetWord);
      if (cleanSentenceRes.hasChanges) setSentence(targetSentence);

      const data = await safeFetchJson<LookupResponse>('/api/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: targetWord, sentence: targetSentence }),
      });
      setResponse(data);
      if (data.isExistingExample) {
        setSaved(true);
        setSaveDuplicate(true);
        setSavedChunk(null);
        if (data.source) setSourceTag(data.source);
        setIsEditingSource(false);
        setMeaningVariants(data.variants && data.variants.length > 0 ? data.variants : [data.result.contextualMeaning]);
      } else {
        setMeaningVariants([data.result.contextualMeaning]);
      }
      setCurrentVariantIndex(0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleReroll = async () => {
    if (!response || !word.trim() || !sentence.trim() || isRerolling) return;
    setIsRerolling(true);
    setError('');

    try {
      const data = await safeFetchJson<{ contextualMeaning: string }>('/api/reroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: word.trim(),
          sentence: sentence.trim(),
          previousMeanings: meaningVariants
        }),
      });

      const newVariants = [...meaningVariants, data.contextualMeaning];
      setMeaningVariants(newVariants);
      setCurrentVariantIndex(newVariants.length - 1);
      
      // Update response object so other parts use the new meaning
      setResponse({
        ...response,
        result: {
          ...response.result,
          contextualMeaning: data.contextualMeaning
        }
      });
      
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsRerolling(false);
    }
  };

  const handlePrevVariant = () => {
    if (currentVariantIndex > 0) {
      const newIdx = currentVariantIndex - 1;
      setCurrentVariantIndex(newIdx);
      if (response) {
        setResponse({ ...response, result: { ...response.result, contextualMeaning: meaningVariants[newIdx] } });
      }
    }
  };

  const handleNextVariant = () => {
    if (currentVariantIndex < meaningVariants.length - 1) {
      const newIdx = currentVariantIndex + 1;
      setCurrentVariantIndex(newIdx);
      if (response) {
        setResponse({ ...response, result: { ...response.result, contextualMeaning: meaningVariants[newIdx] } });
      }
    }
  };

  const handleSave = async () => {
    if (!response) return;
    setSaving(true);
    try {
      const { result, isExistingWord, existingWordId } = response;
      if (isExistingWord && result.matchedMeaningId) {
        const saveRes = await safeFetchJson<SaveExampleResponse>(`/api/words/meanings/${result.matchedMeaningId}/examples`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sentence: sentence.trim(), source: sourceTag }),
        });
        if (saveRes.chunk) setSavedChunk(saveRes.chunk);
        if (saveRes.isDuplicate) setSaveDuplicate(true);
      } else if (isExistingWord && !result.matchedMeaningId) {
        await safeFetchJson(`/api/words/${existingWordId}/meanings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            meaning: {
              contextualMeaning: meaningVariants[currentVariantIndex],
              synonyms: result.synonyms,
              collocations: result.collocations,
            },
            sentence: sentence.trim(),
            source: sourceTag,
          }),
        });
      } else {
        await safeFetchJson('/api/words', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            word: result.word,
            phonetic: result.phonetic,
            partOfSpeech: result.partOfSpeech,
            meaning: {
              contextualMeaning: meaningVariants[currentVariantIndex],
              synonyms: result.synonyms,
              collocations: result.collocations,
            },
            sentence: sentence.trim(),
            source: sourceTag,
          }),
        });
      }
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const r = response?.result;

  return (
    <div className="lookup-page animate-in">
      {/* Header */}
      <div className="page-header">
        <h1 className="page-title">
          <span className="page-title-icon">🔍</span>
          Contextual Lookup
        </h1>
        <p className="page-subtitle">Enter a word and its sentence to get AI-powered contextual analysis</p>
      </div>

      {/* Input */}
      <div className="lookup-form card">
        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label" htmlFor="word-input">Word or Phrase</label>
            {wordFeedback && (
              <span className={`format-feedback-badge ${wordFeedback.type}`}>
                {wordFeedback.message}
              </span>
            )}
          </div>
          <div className="input-wrapper">
            <input
              id="word-input"
              className="input"
              type="text"
              placeholder="e.g. elaborate"
              value={word}
              onChange={e => setWord(e.target.value)}
              onPaste={handleWordPaste}
              onKeyDown={e => { if (e.key === 'Enter') handleLookup(); }}
            />
            {word && (
              <button 
                type="button"
                className="clear-button"
                onClick={() => setWord('')}
                aria-label="Clear word"
              >
                ×
              </button>
            )}
          </div>
        </div>
        <div className="form-group">
          <div className="form-label-row">
            <label className="form-label" htmlFor="sentence-input">Sentence Context</label>
            {sentenceFeedback && (
              <span className={`format-feedback-badge ${sentenceFeedback.type}`}>
                {sentenceFeedback.message}
              </span>
            )}
          </div>
          <div className="input-wrapper">
            <textarea
              id="sentence-input"
              className="input textarea"
              placeholder="e.g. She asked him to elaborate on his proposal."
              rows={3}
              value={sentence}
              onChange={e => setSentence(e.target.value)}
              onPaste={handleSentencePaste}
            />
            {sentence && (
              <button 
                type="button"
                className="clear-button clear-button-textarea"
                onClick={() => setSentence('')}
                aria-label="Clear sentence"
              >
                ×
              </button>
            )}
          </div>
        </div>
        <button
          className="btn btn-primary lookup-submit"
          onClick={handleLookup}
          disabled={loading || !word.trim() || !sentence.trim()}
        >
          {loading ? <><span className="spinner" /> Looking up...</> : <><span>🔍</span> Look Up</>}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="lookup-error card animate-in">
          <div className="lookup-error-main">
            <span className="lookup-error-icon">⚠️</span>
            <div className="lookup-error-content">
              <div className="lookup-error-title">Lookup Failed (查词未完成)</div>
              <p className="lookup-error-message">{error}</p>
              <div className="lookup-error-hint">
                💡 建议检查：网络连接状况，或前往 <strong>Settings (设置)</strong> 页面检查所配置的大模型服务、API Key 及余额是否正常。
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary lookup-retry-btn"
            onClick={handleLookup}
            disabled={loading || !word.trim() || !sentence.trim()}
          >
            {loading ? <><span className="spinner" /> Retrying...</> : <>🔄 Retry (重试查词)</>}
          </button>
        </div>
      )}

      {/* Result */}
      {r && (
        <div className="result-card card animate-in">
          {/* Status */}
          {response.isExistingWord && (
            <div className={`result-status ${response.isExistingExample ? 'status-duplicate' : r.matchedMeaningId ? 'status-matched' : 'status-new'}`}>
              {response.isExistingExample
                ? '⚠️ This example sentence already exists in your dictionary'
                : r.matchedMeaningId
                ? '📌 Existing meaning matched — example sentence will be added'
                : '✨ New meaning discovered for this word'}
            </div>
          )}

          {/* Word hero section */}
          <div className="result-hero">
            <div className="result-hero-left">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h2 className="result-word font-english">{r.word}</h2>
                <SpeakButton text={r.word} size="md" />
              </div>
              <div className="result-meta">
                <span className="result-phonetic font-mono">{r.phonetic}</span>
                <span className="result-pos-badge">{r.partOfSpeech}</span>
              </div>
            </div>
        </div>

          {/* Meaning */}
          <div className="result-body">
            <div className="result-block meaning-block">
              <div className="block-label">Contextual Meaning</div>
              <p className="block-meaning">{meaningVariants[currentVariantIndex]}</p>
              
              {/* Reroll Controls */}
              <div className="reroll-controls">
                <div className="reroll-nav">
                  <button 
                    className="btn-icon" 
                    onClick={handlePrevVariant} 
                    disabled={currentVariantIndex === 0}
                    title="Previous explanation"
                  >◀</button>
                  <span className="reroll-counter">{currentVariantIndex + 1} / {meaningVariants.length}</span>
                  <button 
                    className="btn-icon" 
                    onClick={handleNextVariant} 
                    disabled={currentVariantIndex === meaningVariants.length - 1}
                    title="Next explanation"
                  >▶</button>
                </div>
                {!response.isExistingExample && (
                  <button 
                    className={`btn btn-secondary btn-sm reroll-btn ${isRerolling ? 'loading' : ''}`}
                    onClick={handleReroll}
                    disabled={isRerolling}
                  >
                    <span className="reroll-icon">🎲</span>
                    {isRerolling ? 'Rolling...' : 'Roll New Explanation'}
                  </button>
                )}
              </div>
            </div>

            {/* Synonyms & Collocations side by side */}
            <div className="result-grid">
              {r.synonyms && r.synonyms.length > 0 && (
                <div className="result-block">
                  <div className="block-label">Synonyms</div>
                  <div className="block-chips">
                    {r.synonyms.map((s, i) => (
                      <span key={i} className="chip chip-synonym font-english">{s}</span>
                    ))}
                  </div>
                </div>
              )}

              {r.collocations && r.collocations.length > 0 && (
                <div className="result-block">
                  <div className="block-label">Common Collocations</div>
                  <div className="block-chips">
                    {r.collocations.map((c, i) => (
                      <span key={i} className="chip chip-collocation font-english">{c}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Example sentence */}
            <div className="result-block">
              <div className="block-label">Example Sentence</div>
              <div className="block-example-container">
                <div className="block-example-text-row">
                  <p className="block-example">{sentence}</p>
                  <SpeakButton text={sentence} size="sm" />
                </div>
                
                {/* 来源标签移到此处，并保持失焦/回车保存交互 */}
                {!saved ? (
                  <div className="block-example-source-row">
                    {(!sourceTag || isEditingSource) ? (
                      <div className="tag-input-wrap">
                        <SourceAutocomplete
                          value={sourceTag}
                          onChange={setSourceTag}
                          onSave={(val) => {
                            const finalVal = val !== undefined ? val : sourceTag;
                            setSourceTag(finalVal);
                            setIsEditingSource(false);
                          }}
                          placeholder="Sentence Source"
                        />
                      </div>
                    ) : (
                      <div className="lookup-source-tag-display">
                        <span 
                          className="source-tag-badge clickable-tag" 
                          onClick={() => setIsEditingSource(true)}
                          title="Click to edit source"
                          style={{ cursor: 'pointer' }}
                        >
                          {sourceTag || '+ Add Source'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  sourceTag && (
                    <div className="block-example-source-row">
                      <div className="lookup-source-tag-display">
                        <span className="source-tag-badge">{sourceTag}</span>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Save Section */}
            <div className="result-save-section" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', marginTop: '8px' }}>
              {!saved ? (
                <button className="btn btn-primary save-btn" onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving...' : '📖 Save to Dictionary'}
                </button>
              ) : (
                <>
                  <div className="save-success">
                    <span className="save-success-icon">{saveDuplicate ? 'ℹ️' : '✅'}</span>
                    <span>{saveDuplicate ? 'Already in dictionary' : 'Saved to dictionary!'}</span>
                  </div>
                  {savedChunk && !response.isExistingExample && (
                    <div className="saved-chunk-summary" style={{ marginTop: '16px', padding: '16px', background: 'var(--bg-secondary, #f8f9fa)', borderRadius: '8px', width: '100%' }}>
                      {saveDuplicate && (
                        <div style={{ marginBottom: '12px', padding: '8px 12px', background: '#fff3cd', borderRadius: '6px', fontSize: '13px', color: '#856404' }}>
                          ⚠️ This example sentence already exists in this meaning chunk.
                        </div>
                      )}
                      <div style={{ marginBottom: '8px', fontSize: '13px', color: 'var(--text-secondary, #6b7280)' }}>
                        Meaning chunk updated — {savedChunk.example_count} encounter{savedChunk.example_count !== 1 ? 's' : ''} total
                      </div>
                      <div style={{ fontWeight: 600, marginBottom: '12px' }}>
                        {savedChunk.contextual_meaning}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {savedChunk.examples.map((ex) => (
                          <div key={ex.id} style={{ padding: '8px 12px', background: 'var(--bg-primary, white)', borderRadius: '6px', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                            <span className="font-english" style={{ flex: 1 }}>{ex.sentence}</span>
                            {ex.source && <span style={{ fontSize: '11px', color: 'var(--text-tertiary, #9ca3af)', whiteSpace: 'nowrap' }}>{ex.source}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Debug */}
          <div className="result-debug">
            <button className="btn btn-ghost debug-toggle" onClick={() => setShowDebug(!showDebug)}>
              {showDebug ? '▾ Hide' : '▸ Show'} raw model response
            </button>
            {showDebug && (
              <pre className="debug-code font-mono">{response.rawResponse}</pre>
            )}
          </div>
        </div>
      )}

      {/* Hint */}
      {!response && !loading && !error && (
        <div className="lookup-hint">
          <p>💡 Configure your AI model in <strong>Settings</strong> first, then start looking up words.</p>
        </div>
      )}
    </div>
  );
}
