import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import Navbar from "../components/ui/Navbar";
import GlassCard from "../components/ui/GlassCard";
import Button from "../components/ui/Button";
import SpeechRecorder from "../components/Interview/SpeechRecorder";
import SpeechService from "../services/speech.service";

const BASE = import.meta.env.VITE_API_URL || "/api";

const VALID_STATUS = ["loading", "ready", "question", "listening", "ended", "error"];

export default function InterviewPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [status, setStatus] = useState("setup");
  const [interview, setInterview] = useState(null);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [conversation, setConversation] = useState([]);
  const [remainingTime, setRemainingTime] = useState(0);
  const [error, setError] = useState(null);
  const [messageId, setMessageId] = useState(null);
  const [report, setReport] = useState(null);
  const [permissions, setPermissions] = useState({ camera: "pending", microphone: "pending" });

  // Interview config from query params (passed from Resume wizard)
  const sessionId = params.get("sessionId");
  const company = params.get("company") || "HireReady";
  const role = params.get("role") || "Software Engineer";
  const difficulty = params.get("difficulty") || "medium";
  const type = params.get("type") || "mixed";
  const duration = parseInt(params.get("duration") || "30", 10);
  const resumeId = params.get("resumeId") || null;

  const timerRef = useRef(null);
  const interviewStarted = useRef(false);
  const mediaStreamRef = useRef(null);
  const videoRef = useRef(null);

  const stopMedia = useCallback(() => {
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
  }, []);

  /**
   * Start the real AI interview by calling POST /api/interview/start
   */
  const startInterview = useCallback(async () => {
    try {
      const token = localStorage.getItem("hr_token");
      const config = {
        company,
        role,
        interviewType: type,
        difficulty,
        interviewDuration: duration,
        resumeId,
      };

      const res = await fetch(`${BASE}/interview/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(config),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText.includes("{") ? (JSON.parse(errText).error || errText) : errText);
      }

      const data = await res.json();
      const started = data.data;
      setInterview(started);
      setRemainingTime(duration * 60);

      // Set the first question from start response (if provided)
      if (started.firstQuestion) {
        setCurrentQuestion(started.firstQuestion);
        setMessageId(started.firstQuestion.messageId || null);
        setStatus("question");
      } else {
        setStatus("ready");
      }
    } catch (err) {
      console.error("Failed to start interview:", err);
      setError(err.message || "Failed to start interview");
      setStatus("error");
    }
  }, [company, role, type, difficulty, duration, resumeId]);

  const requestPermissionsAndStart = useCallback(async () => {
    setError(null);
    setPermissions({ camera: "checking", microphone: "checking" });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      mediaStreamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setPermissions({ camera: "ready", microphone: "ready" });
      setStatus("loading");
      await startInterview();
    } catch (err) {
      stopMedia();
      setPermissions({ camera: "denied", microphone: "denied" });
      setError("Camera and microphone access is required. Enable both permissions in your browser settings, then try again.");
      setStatus("setup");
    }
  }, [startInterview, stopMedia]);

  /**
   * Fetch the next question from the AI interviewer
   */
  const fetchNextQuestion = useCallback(async () => {
    try {
      const token = localStorage.getItem("hr_token");
      const res = await fetch(`${BASE}/interview/question`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ contextId: interview.contextId }),
      });

      if (!res.ok) throw new Error(await res.text());

      const data = await res.json();
      const question = data.data;
      setCurrentQuestion(question);
      setMessageId(question.messageId || null);
      setStatus("question");
    } catch (err) {
      console.error("Failed to get next question:", err);
      setError(err.message || "Failed to get next question");
    }
  }, [interview]);

  /**
   * End the interview and generate the final report
   */
  const handleEndInterview = useCallback(async () => {
    try {
      setStatus("loading");
      const token = localStorage.getItem("hr_token");
      const res = await fetch(`${BASE}/interview/end`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ contextId: interview.contextId }),
      });

      if (!res.ok) throw new Error(await res.text());

      const data = await res.json();
      setReport(data.data);
      setStatus("ended");
    } catch (err) {
      console.error("Failed to end interview:", err);
      setError(err.message || "Failed to end interview");
      setStatus("error");
    } finally {
      if (timerRef.current) clearInterval(timerRef.current);
    }
  }, [interview]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopMedia();
    };
  }, [stopMedia]);

  /**
   * Countdown timer
   */
  useEffect(() => {
    if (status !== "question" && status !== "ready") return;

    timerRef.current = setInterval(() => {
      setRemainingTime(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          handleEndInterview();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [status, handleEndInterview]);

  /**
   * Handle transcript from SpeechRecorder
   */
  const handleStatusChange = (data) => {
    if (data.type === "transcript") {
      setConversation(prev => [...prev, { role: "user", content: data.transcript }]);
    }
  };

  /**
   * Submit the answer to the current question and fetch the next one
   */
  const handleSubmitAnswer = async () => {
    if (!messageId) return;
    try {
      const token = localStorage.getItem("hr_token");
      const res = await fetch(`${BASE}/interview/answer`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messageId, answer: "Answer submitted via speech" }),
      });

      if (!res.ok) throw new Error(await res.text());

      const data = await res.json();
      setConversation(prev => [...prev, { role: "assistant", content: JSON.stringify(data.data) }]);

      // Fetch next question
      fetchNextQuestion();
    } catch (err) {
      console.error("Failed to submit answer:", err);
      setError(err.message || "Failed to submit answer");
    }
  };

  // Format remaining time as mm:ss
  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  // Render
  return (
    <div className="min-h-screen bg-bg pt-20">
      <Navbar />

      <main className="mx-auto max-w-5xl px-6 py-10">
        <AnimatePresence mode="wait">
          {status === "loading" && (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-32"
            >
              <div className="h-12 w-12 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <p className="mt-4 text-white/60">Starting your AI interview...</p>
            </motion.div>
          )}

          {status === "error" && (
            <motion.div key="error" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="py-20 text-center">
              <GlassCard className="p-8" glow="#ef4444">
                <div className="text-4xl mb-4">⚠️</div>
                <h2 className="text-xl font-bold text-white mb-2">Interview failed to start</h2>
                <p className="text-white/60 mb-6">{error}</p>
                <div className="flex items-center justify-center gap-3">
                  <Button onClick={() => { setError(null); setStatus("loading"); startInterview(); }}>
                    Retry
                  </Button>
                  <Button variant="ghost" onClick={() => navigate("/resume")}>
                    Back to Resume
                  </Button>
                </div>
              </GlassCard>
            </motion.div>
          )}

          {(status === "ready" || status === "question" || status === "listening") && interview && (
            <motion.div key="active" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-white">
                    {interview.company} · {interview.role}
                  </h1>
                  <p className="text-sm text-white/50">
                    Difficulty: {interview.difficulty || difficulty} · Type: {(interview.interviewType || type).replace("_", " ")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    remainingTime < 60 ? "bg-red-500/20 text-red-400" : "bg-emerald-500/20 text-emerald-400"
                  }`}>
                    ⏱ {formatTime(remainingTime)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={handleEndInterview}>
                    End Interview
                  </Button>
                </div>
              </div>

              {/* Question */}
              {currentQuestion ? (
                <GlassCard className="p-6" glow="#00F2FF">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-widest text-accent">
                    {currentQuestion.type === "first" ? "First Question" : "Follow-up Question"}
                  </div>
                  <p className="text-lg text-white leading-relaxed">{currentQuestion.question}</p>
                  {currentQuestion.topic && (
                    <div className="mt-3 flex items-center gap-2">
                      <span className="px-2 py-0.5 text-xs rounded-full bg-white/10 text-white/70">#{currentQuestion.topic}</span>
                      <span className="px-2 py-0.5 text-xs rounded-full bg-white/10 text-white/70">
                        Difficulty: {currentQuestion.difficulty}
                      </span>
                    </div>
                  )}
                </GlassCard>
              ) : (
                <GlassCard className="p-6 text-center">
                  <p className="text-white/70">Click below to get your first question.</p>
                  <Button className="mt-4" onClick={fetchNextQuestion}>Get First Question</Button>
                </GlassCard>
              )}

              {/* Speech Recorder */}
              <GlassCard className="p-0 overflow-hidden">
                <SpeechRecorder
                  interviewId={interview.interviewId}
                  contextId={interview.contextId}
                  onStatusChange={handleStatusChange}
                  isQuestionActive={status === "question" || status === "listening"}
                />
              </GlassCard>

              {/* Conversation Log (compact) */}
              {conversation.length > 0 && (
                <div className="max-h-48 overflow-y-auto space-y-2 rounded-xl bg-white/5 p-4">
                  <p className="text-xs font-semibold uppercase tracking-widest text-white/40">Transcript</p>
                  {conversation.map((msg, i) => (
                    <p key={i} className={`text-sm ${msg.role === "user" ? "text-accent" : "text-white/60"}`}>
                      <strong>{msg.role === "user" ? "You:" : "AI:"}</strong> {msg.content}
                    </p>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {status === "ended" && report && (
            <motion.div key="ended" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="py-10">
              <GlassCard className="p-8" glow="#34D399">
                <div className="text-center mb-6">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20">
                    <svg className="h-8 w-8 text-emerald-400" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">Interview Complete!</h2>
                  <p className="text-white/60">Your AI evaluation has been generated.</p>
                </div>

                {report.overallScore && (
                  <div className="mb-6 text-center">
                    <span className="text-5xl font-bold text-accent">{report.overallScore}%</span>
                    <p className="text-sm text-white/50 mt-1">Overall Score</p>
                  </div>
                )}

                {report.summary && (
                  <p className="mb-6 text-white/80 leading-relaxed">{report.summary}</p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                  {report.strengths?.length > 0 && (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-4">
                      <h3 className="font-semibold text-emerald-400 mb-2">Strengths</h3>
                      <ul className="list-disc list-inside space-y-1 text-white/70 text-sm">
                        {report.strengths.map((s, i) => <li key={i}>{s}</li>)}
                      </ul>
                    </div>
                  )}
                  {report.weaknesses?.length > 0 && (
                    <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-4">
                      <h3 className="font-semibold text-red-400 mb-2">Areas to Improve</h3>
                      <ul className="list-disc list-inside space-y-1 text-white/70 text-sm">
                        {report.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center gap-3">
                  <Button onClick={() => navigate("/dashboard")}>Go to Dashboard</Button>
                  <Button variant="ghost" onClick={() => navigate("/resume")}>Back to Resume</Button>
                </div>
              </GlassCard>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
