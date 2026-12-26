import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, X, Check, AlertTriangle, Sparkles, Minus, Plus } from 'lucide-react';
import { BOTTLES_PER_BOX, calculateTotalBottles } from '../../utils/inventoryCount';
import { parseVoiceStockBatch } from '../../utils/voiceStockParser';

const VoiceCountModal = ({
  isOpen,
  onClose,
  products = [],
  productData = {},
  onApplyVerifiedEntries
}) => {
  const [language, setLanguage] = useState('en-IN');
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [micError, setMicError] = useState('');
  const [parsedItems, setParsedItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState({});
  const recognitionRef = useRef(null);

  const SpeechRecognitionAPI =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  if (!isOpen) return null;

  const runInterpretation = (textToParse) => {
    const items = parseVoiceStockBatch(textToParse, products, BOTTLES_PER_BOX);
    setParsedItems(items);
    const nextSelected = {};
    items.forEach((item) => {
      nextSelected[item.id] = Boolean(item.productId && item.hasQuantity);
    });
    setSelectedIds(nextSelected);
  };

  const startListening = () => {
    if (!SpeechRecognitionAPI) {
      setMicError(
        'Voice microphone API is not supported in this browser. Use Chrome on Android/Desktop or type/paste spoken text below.'
      );
      return;
    }

    setMicError('');
    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = language;
      recognition.continuous = true;
      recognition.interimResults = true;

      let committedText = transcript ? `${transcript.trim()} ` : '';

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            committedText += `${piece}. `;
          } else {
            interim += piece;
          }
        }
        const combined = (committedText + interim).trim();
        setTranscript(combined);
        runInterpretation(combined);
      };

      recognition.onerror = (event) => {
        setMicError(
          event.error === 'not-allowed'
            ? 'Microphone permission denied. Please allow mic access or type/paste below.'
            : `Speech recognition error (${event.error}). You can edit or type manually below.`
        );
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch (err) {
      setMicError('Unable to start microphone. Please use the manual text box below.');
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsListening(false);
    runInterpretation(transcript);
  };

  const updateParsedItem = (itemId, patch) => {
    setParsedItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const nextBoxes = patch.boxes !== undefined ? Math.max(0, Number(patch.boxes) || 0) : item.boxes;
        const nextLoose =
          patch.looseBottles !== undefined ? Math.max(0, Number(patch.looseBottles) || 0) : item.looseBottles;
        const nextProductId = patch.productId !== undefined ? patch.productId : item.productId;
        const matchedProduct = products.find((p) => p.id === nextProductId) || null;

        return {
          ...item,
          ...patch,
          productId: nextProductId,
          matchedProduct,
          boxes: nextBoxes,
          looseBottles: nextLoose,
          totalBottles: calculateTotalBottles(nextBoxes, nextLoose, BOTTLES_PER_BOX)
        };
      })
    );
  };

  const handleApply = () => {
    const confirmed = parsedItems.filter(
      (item) => selectedIds[item.id] && item.productId
    );
    if (confirmed.length === 0) return;

    onApplyVerifiedEntries(confirmed);
    setTranscript('');
    setParsedItems([]);
    setSelectedIds({});
    onClose();
  };

  const exampleProduct = products[0]?.product_name || 'Kingfisher Strong';
  const exampleText = `${exampleProduct}, 10 boxes and 7 bottles`;

  const selectedValidCount = parsedItems.filter(
    (item) => selectedIds[item.id] && item.productId
  ).length;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '720px', maxHeight: '92vh', overflowY: 'auto', padding: '1.25rem' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem', lineHeight: 1.3 }}>Voice Inventory Entry | वॉइस स्टॉक एंट्री</h2>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.82rem', color: '#666' }}>
              Review and confirm every detected item before applying. Voice never auto-submits.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice modal"
            style={{
              minWidth: '44px',
              minHeight: '44px',
              border: '1px solid #ddd',
              borderRadius: '8px',
              background: '#fff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Speech Language & Mic Controls */}
        <div
          style={{
            padding: '0.9rem',
            backgroundColor: '#f8f9fa',
            borderRadius: '10px',
            border: '1px solid #dee2e6',
            marginBottom: '1rem'
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', marginBottom: '0.75rem' }}>
            <select
              aria-label="Voice recognition language"
              className="form-control"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              style={{ flex: '1 1 160px', minHeight: '44px', padding: '0.5rem 0.75rem' }}
            >
              <option value="en-IN">English (India) / Hinglish</option>
              <option value="hi-IN">Hindi (हिन्दी)</option>
              <option value="en-US">English (US)</option>
            </select>

            <button
              type="button"
              onClick={isListening ? stopListening : startListening}
              className="btn"
              style={{
                flex: '1 1 180px',
                minHeight: '44px',
                backgroundColor: isListening ? '#d32f2f' : '#1565c0',
                color: '#fff',
                borderColor: isListening ? '#d32f2f' : '#1565c0',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem'
              }}
            >
              {isListening ? <MicOff size={18} /> : <Mic size={18} />}
              {isListening ? 'Stop Listening' : 'Start Voice Mic'}
            </button>
          </div>

          {!SpeechRecognitionAPI && (
            <div style={{ fontSize: '0.8rem', color: '#856404', backgroundColor: '#fff3cd', padding: '0.6rem', borderRadius: '6px', marginBottom: '0.6rem' }}>
              Live microphone Speech API is unavailable in this browser. Type or use keyboard voice dictation in the box below.
            </div>
          )}

          {micError && (
            <div style={{ fontSize: '0.8rem', color: '#c62828', backgroundColor: '#ffebee', padding: '0.6rem', borderRadius: '6px', marginBottom: '0.6rem' }}>
              {micError}
            </div>
          )}

          <label htmlFor="voiceTranscriptInput" style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', marginBottom: '0.35rem' }}>
            Spoken Text / Quick Dictation (separate items with new lines or semicolons)
          </label>
          <textarea
            id="voiceTranscriptInput"
            className="form-control"
            rows="3"
            value={transcript}
            onChange={(e) => {
              setTranscript(e.target.value);
              runInterpretation(e.target.value);
            }}
            placeholder={`Example: "${exampleText}"`}
            style={{ padding: '0.75rem', fontSize: '0.95rem', minHeight: '84px' }}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.6rem', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => runInterpretation(transcript)}
              className="btn btn-primary"
              style={{ width: 'auto', minHeight: '42px', padding: '0.45rem 0.9rem', fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Sparkles size={15} />
              Parse Text
            </button>
            <button
              type="button"
              onClick={() => {
                setTranscript(exampleText);
                runInterpretation(exampleText);
              }}
              style={{
                minHeight: '40px',
                padding: '0.4rem 0.7rem',
                border: '1px dashed #666',
                borderRadius: '6px',
                backgroundColor: '#fff',
                color: '#333',
                fontSize: '0.78rem',
                cursor: 'pointer'
              }}
            >
              Try Sample: &ldquo;{exampleText}&rdquo;
            </button>
          </div>
        </div>

        {/* Parsed Results Requiring Explicit Verification */}
        <div>
          <h3 style={{ margin: '0 0 0.75rem 0', fontSize: '1rem', fontWeight: '700' }}>
            Interpreted Results ({parsedItems.length}) — Verify Before Applying
          </h3>

          {parsedItems.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', backgroundColor: '#f8f9fa', borderRadius: '8px', color: '#666', fontSize: '0.9rem' }}>
              Speak or enter product counts like <em>&ldquo;Beer A, 10 boxes and 7 bottles&rdquo;</em> to preview here.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {parsedItems.map((item) => {
                const openingQty = Number(productData[item.productId]?.openingStock ?? 0);
                const exceedsOpening = item.productId && item.totalBottles > openingQty;

                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '0.9rem',
                      borderRadius: '10px',
                      border: `2px solid ${
                        !item.productId || exceedsOpening
                          ? '#d32f2f'
                          : item.needsReview
                            ? '#ff9800'
                            : '#4caf50'
                      }`,
                      backgroundColor: '#fff'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.85rem', fontWeight: '700', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedIds[item.id] && item.productId)}
                          disabled={!item.productId}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({ ...prev, [item.id]: e.target.checked }))
                          }
                          style={{ width: '18px', height: '18px' }}
                        />
                        Apply This Row
                      </label>
                      <span style={{ fontSize: '0.78rem', color: '#555' }}>
                        Heard: &ldquo;{item.rawSegment}&rdquo;
                      </span>
                    </div>

                    {item.warnings.length > 0 && (
                      <div style={{ fontSize: '0.78rem', color: '#856404', backgroundColor: '#fff3cd', padding: '0.45rem 0.6rem', borderRadius: '6px', marginBottom: '0.55rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <AlertTriangle size={14} />
                        <span>{item.warnings[0]}</span>
                      </div>
                    )}

                    {/* Product Selection & Candidate Quick Picks */}
                    <div style={{ marginBottom: '0.6rem' }}>
                      <select
                        className="form-control"
                        value={item.productId}
                        onChange={(e) => {
                          const nextProdId = e.target.value;
                          updateParsedItem(item.id, { productId: nextProdId });
                          if (nextProdId) {
                            setSelectedIds((prev) => ({ ...prev, [item.id]: true }));
                          }
                        }}
                        style={{ padding: '0.6rem', fontSize: '0.95rem', minHeight: '44px' }}
                      >
                        <option value="">-- Select Product --</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.product_name}
                          </option>
                        ))}
                      </select>

                      {item.candidates?.length > 1 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.4rem' }}>
                          {item.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => {
                                updateParsedItem(item.id, { productId: cand.id });
                                setSelectedIds((prev) => ({ ...prev, [item.id]: true }));
                              }}
                              style={{
                                padding: '0.25rem 0.55rem',
                                fontSize: '0.75rem',
                                borderRadius: '999px',
                                border: '1px solid #1565c0',
                                backgroundColor: item.productId === cand.id ? '#1565c0' : '#e3f2fd',
                                color: item.productId === cand.id ? '#fff' : '#0d47a1',
                                cursor: 'pointer'
                              }}
                            >
                              {cand.product_name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Editable Boxes & Loose Verification */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '0.6rem' }}>
                      <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: '600', display: 'block', marginBottom: '0.2rem' }}>
                          Boxes (×24)
                        </label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <button
                            type="button"
                            onClick={() => updateParsedItem(item.id, { boxes: Math.max(0, item.boxes - 1) })}
                            style={{ minWidth: '40px', minHeight: '40px', border: '1px solid #000', borderRadius: '6px', background: '#fff', cursor: 'pointer', flexShrink: 0 }}
                          >
                            <Minus size={14} />
                          </button>
                          <input
                            type="number"
                            min="0"
                            className="form-control no-spinner"
                            value={item.boxes}
                            onChange={(e) => updateParsedItem(item.id, { boxes: e.target.value })}
                            style={{ padding: '0.4rem', textAlign: 'center', minHeight: '40px', minWidth: 0 }}
                          />
                          <button
                            type="button"
                            onClick={() => updateParsedItem(item.id, { boxes: item.boxes + 1 })}
                            style={{ minWidth: '40px', minHeight: '40px', border: '1px solid #000', borderRadius: '6px', background: '#000', color: '#fff', cursor: 'pointer', flexShrink: 0 }}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label style={{ fontSize: '0.75rem', fontWeight: '600', display: 'block', marginBottom: '0.2rem' }}>
                          Loose Bottles
                        </label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <button
                            type="button"
                            onClick={() => updateParsedItem(item.id, { looseBottles: Math.max(0, item.looseBottles - 1) })}
                            style={{ minWidth: '40px', minHeight: '40px', border: '1px solid #000', borderRadius: '6px', background: '#fff', cursor: 'pointer', flexShrink: 0 }}
                          >
                            <Minus size={14} />
                          </button>
                          <input
                            type="number"
                            min="0"
                            className="form-control no-spinner"
                            value={item.looseBottles}
                            onChange={(e) => updateParsedItem(item.id, { looseBottles: e.target.value })}
                            style={{ padding: '0.4rem', textAlign: 'center', minHeight: '40px', minWidth: 0 }}
                          />
                          <button
                            type="button"
                            onClick={() => updateParsedItem(item.id, { looseBottles: item.looseBottles + 1 })}
                            style={{ minWidth: '40px', minHeight: '40px', border: '1px solid #000', borderRadius: '6px', background: '#000', color: '#fff', cursor: 'pointer', flexShrink: 0 }}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: '0.55rem', fontSize: '0.85rem', fontWeight: '700', color: exceedsOpening ? '#c62828' : '#1b5e20' }}>
                      Calculated Closing Stock: {item.totalBottles} bottles
                      {item.productId ? ` (Opening: ${openingQty}${exceedsOpening ? ' — exceeds opening!' : ''})` : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1.25rem', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary"
            style={{ width: 'auto', minHeight: '44px' }}
          >
            Discard
          </button>
          <button
            type="button"
            disabled={selectedValidCount === 0}
            onClick={handleApply}
            className="btn btn-success"
            style={{
              width: 'auto',
              minHeight: '44px',
              backgroundColor: selectedValidCount > 0 ? '#2e7d32' : '#9e9e9e',
              borderColor: selectedValidCount > 0 ? '#2e7d32' : '#9e9e9e',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem'
            }}
          >
            <Check size={17} />
            Apply {selectedValidCount} Verified {selectedValidCount === 1 ? 'Item' : 'Items'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default VoiceCountModal;
