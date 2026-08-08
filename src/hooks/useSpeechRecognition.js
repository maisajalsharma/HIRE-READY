// Custom hook for Web Speech API integration
// Provides real-time speech recognition with auto-save, pause/resume, and error handling
import { useState, useEffect, useCallback, useRef } from 'react';

const useSpeechRecognition = (options = {}) => {
  const {
    onTranscriptUpdate,
    onFinalTranscript,
    onStart,
    onStop,
    onError,
    onAutoSave,
    continuous = true,
    interimResults = true,
    language = 'en-US',
    autoSaveInterval = 3000, // 3 seconds
    maxSilenceTimeout = 5000, // Stop after 5 seconds of silence
  } = options;

  const [isListening, setIsListening] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isSupported, setIsSupported] = useState(false);
  const [error, setError] = useState(null);
  const [confidence, setConfidence] = useState(0);
  const [wordCount, setWordCount] = useState(0);
  const [startTime, setStartTime] = useState(null);
  const [endTime, setEndTime] = useState(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  const recognitionRef = useRef(null);
  const autoSaveRef = useRef(null);
  const silenceTimeoutRef = useRef(null);
  const transcriptHistoryRef = useRef([]);
  const finalTranscriptRef = useRef('');

  // Initialize SpeechRecognition API
  useEffect(() => {
    if (typeof window === 'undefined' || !('SpeechRecognition' in window) &&
        !('webkitSpeechRecognition' in window)) {
      setIsSupported(false);
      setError('Speech Recognition is not supported in this browser');
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognitionRef.current = new SpeechRecognition();

    const instance = recognitionRef.current;
    instance.continuous = continuous;
    instance.interimResults = interimResults;
    instance.lang = language;

    // Event handlers
    instance.onstart = () => {
      setIsListening(true);
      setIsRecording(true);
      setError(null);
      setStartTime(Date.now());
      setElapsedTime(0);
      if (onStart) onStart();
    };

    instance.onend = () => {
      setIsListening(false);
      setIsRecording(false);
      clearTimeout(silenceTimeoutRef.current);
      setEndTime(Date.now());
      if (onStop) onStop();
    };

    instance.onspeechstart = () => {
      // User has started speaking
      clearTimeout(silenceTimeoutRef.current);
    };

    instance.onspeechend = () => {
      // User has stopped speaking for a while
      silenceTimeoutRef.current = setTimeout(() => {
        if (isRecording) {
          instance.stop();
        }
      }, maxSilenceTimeout);
    };

    instance.onresult = (event) => {
      let currentTranscript = '';
      let currentInterimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcriptText = result[0].transcript;

        if (result.isFinal) {
          currentTranscript += transcriptText;
          currentInterimTranscript = '';
          setConfidence(result[0].confidence || 0);

          // Add to final transcript
          finalTranscriptRef.current += ' ' + transcriptText;
          setTranscript(finalTranscriptRef.current.trim());

          // Update word count
          const newWords = transcriptText.trim().split(/\s+/).length;
          setWordCount(prev => prev + newWords);

          if (onFinalTranscript) {
            onFinalTranscript(finalTranscriptRef.current.trim(), {
              wordCount: newWords,
              confidence: result[0].confidence || 0,
              timestamp: Date.now(),
            });
          }
        } else {
          currentInterimTranscript += transcriptText;
          setInterimTranscript(currentInterimTranscript);
        }
      }

      if (currentTranscript && onTranscriptUpdate) {
        onTranscriptUpdate(finalTranscriptRef.current.trim() + currentInterimTranscript, {
          isFinal: false,
        });
      }
    };

    instance.onerror = (event) => {
      setError(`Speech recognition error: ${event.error}`);
      if (onError) onError(event.error);

      // Don't stop recording on non-fatal errors
      if (event.error === 'no-speech' || event.error === 'audio-capture') {
        return;
      }

      instance.stop();
    };

    setIsSupported(true);

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      clearTimeout(autoSaveRef.current);
      clearTimeout(silenceTimeoutRef.current);
    };
  }, [
    continuous,
    interimResults,
    language,
    maxSilenceTimeout,
    onTranscriptUpdate,
    onFinalTranscript,
    onStart,
    onStop,
    onError,
  ]);

  // Auto-save functionality
  useEffect(() => {
    if (autoSaveInterval > 0 && transcript && isRecording && !isPaused) {
      autoSaveRef.current = setTimeout(() => {
        if (onAutoSave && transcript.trim()) {
          onAutoSave({
            transcript,
            interimTranscript,
            isFinal: true,
            wordCount,
            confidence,
            startTime,
            elapsedTime,
          });
        }
      }, autoSaveInterval);

      return () => clearTimeout(autoSaveRef.current);
    }
  }, [autoSaveInterval, transcript, interimTranscript, isRecording, isPaused, wordCount, confidence, startTime, elapsedTime, onAutoSave]);

  // Timer for elapsed time
  useEffect(() => {
    let interval;
    if (isRecording && startTime && !isPaused) {
      interval = setInterval(() => {
        setElapsedTime(Date.now() - startTime);
      }, 100);
    } else {
      setElapsedTime(0);
    }

    return () => clearInterval(interval);
  }, [isRecording, startTime, isPaused]);

  // Control functions
  const start = useCallback(() => {
    if (!recognitionRef.current || !isSupported) return;

    // Reset state
    setTranscript('');
    setInterimTranscript('');
    setError(null);
    setWordCount(0);
    setConfidence(0);
    finalTranscriptRef.current = '';
    transcriptHistoryRef.current = [];

    recognitionRef.current.start();
  }, [isSupported]);

  const stop = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  }, []);

  const pause = useCallback(() => {
    setIsPaused(true);
  }, []);

  const resume = useCallback(() => {
    setIsPaused(false);
  }, []);

  const clear = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    setTranscript('');
    setInterimTranscript('');
    setIsListening(false);
    setIsRecording(false);
    setError(null);
    setWordCount(0);
    setConfidence(0);
    finalTranscriptRef.current = '';
    transcriptHistoryRef.current = [];
    setStartTime(null);
    setEndTime(null);
  }, []);

  return {
    // State
    isSupported,
    isListening,
    isRecording,
    isPaused,
    transcript,
    interimTranscript,
    error,
    confidence,
    wordCount,
    elapsedTime,
    startTime,
    endTime,

    // Control functions
    start,
    stop,
    pause,
    resume,
    clear,

    // Helper functions
    hasTranscript: !!transcript.trim(),
    isEmpty: !transcript.trim() && !interimTranscript.trim(),
    isFinal: !!finalTranscriptRef.current,
  };
};

export default useSpeechRecognition;