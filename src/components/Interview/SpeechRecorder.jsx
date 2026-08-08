// SpeechRecorder Component - main speech recognition interface
import React, { useRef, useEffect } from 'react';
import useSpeechRecognition from '../../hooks/useSpeechRecognition';
import TranscriptBox from './TranscriptBox';
import MicStatus from './MicStatus';
import SpeechService from '../../services/speech.service';

const SpeechRecorder = ({
  interviewId,
  contextId,
  onStatusChange,
  onQuestion,
  isQuestionActive,
}) => {
  const autoSaveRef = useRef(null);
  const stopTimeoutRef = useRef(null);

  // Initialize speech recognition hook
  const speechParams = {
    continuous: true,
    interimResults: true,
    language: 'en-US',
    autoSaveInterval: 3000,
    maxSilenceTimeout: 5000,
  };

  // Use the speech recognition hook
  const {
    isSupported,
    isListening,
    isRecording,
    isPaused,
    transcript,
    interimTranscript,
    error,
    wordCount,
    elapsedTime,
    start,
    stop,
    pause,
    resume,
    clear,
  } = useSpeechRecognition({
    ...speechParams,
    onTranscriptUpdate: (fullTranscript) => {
      if (onStatusChange) onStatusChange({ type: 'transcript', transcript: fullTranscript });
    },
    onFinalTranscript: (finalTranscript) => {
      SpeechService.submitTranscript({
        interviewId,
        contextId,
        questionId: 'current',
        transcript: finalTranscript,
        startTime: Date.now() - elapsedTime * 1000,
        endTime: Date.now(),
        responseDuration: elapsedTime * 1000,
        wordCount: finalTranscript.trim().split(/\s+/).length,
        topic: 'general',
        difficulty: 'medium',
      }).catch(err => console.error('Error submitting transcript:', err));
    },
    onError: (err) => {
      console.error('Speech recognition error:', err);
      if (onStatusChange) onStatusChange({ type: 'error', error: err });
    },
  });

  // Auto-save interim results
  useEffect(() => {
    if (interimTranscript && !error && isRecording) {
      autoSaveRef.current = setTimeout(() => {
        SpeechService.autoSaveTranscript({
          interviewId,
          contextId,
          questionId: 'current',
          transcript: interimTranscript,
          isFinal: false,
          startTime: Date.now() - elapsedTime * 1000,
        }).catch(saveErr => console.error('Auto-save error:', saveErr));
      }, 3000);
    }

    return () => {
      if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    };
  }, [interimTranscript, interviewId, contextId, isRecording, error, elapsedTime]);

  // Stop recording when the question is no longer active
  useEffect(() => {
    if (!isQuestionActive && isRecording) {
      stopTimeoutRef.current = setTimeout(() => {
        stop();
      }, 1000);
    }

    return () => {
      if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
    };
  }, [isQuestionActive, isRecording, stop]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
      if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
      stop();
    };
  }, [stop]);

  const handleToggleRecording = () => {
    if (isRecording) {
      stop();
    } else {
      start();
    }
  };

  return (
    <div className="flex flex-col h-full space-y-5 bg-gray-900 text-white p-4 overflow-hidden">
      {/* Mic Status Indicator */}
      <div className="w-full max-w-md mx-auto text-center">
        <MicStatus
          isListening={isListening}
          isRecording={isRecording}
          isPaused={isPaused}
          isSupported={isSupported}
          error={error}
        />
      </div>

      {/* Live Transcript Display */}
      <TranscriptBox
        transcript={transcript}
        interimTranscript={interimTranscript}
        isFinal={!isRecording || !!error}
        isRecording={isRecording}
        error={error}
      />

      {/* Recording Controls */}
      <div className="flex items-center justify-between bg-gray-800 rounded-lg px-4 py-3">
        <div className="flex flex-1 space-x-4">
          <button
            onClick={handleToggleRecording}
            className="flex flex-row items-center space-x-2 px-4 py-2 bg-red-700 text-sm font-medium rounded hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!isSupported}
          >
            {isRecording ? 'Stop' : 'Start'}
          </button>

          {isRecording && (
            <button
              onClick={() => (isPaused ? resume() : pause())}
              className="px-4 py-2 bg-yellow-700 text-sm font-medium rounded hover:bg-yellow-800"
            >
              {isPaused ? 'Resume' : 'Pause'}
            </button>
          )}
        </div>
      </div>

      {/* Status and stats */}
      <div className="text-xs opacity-70 flex items-center space-x-2 justify-end">
        {error && (
          <span className="text-red-300 font-medium bg-red-900 px-2 py-1 rounded">
            {error}
          </span>
        )}
        <span>Duration: {Math.floor(elapsedTime)}s</span>
        <span>Words: {wordCount}</span>
      </div>
    </div>
  );
};

export default SpeechRecorder;