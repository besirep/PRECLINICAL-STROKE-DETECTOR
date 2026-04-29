import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI, Type } from "@google/genai";
import cors from "cors";
import dotenv from "dotenv";
import { TelemetryData, EvaluationResult } from "./src/types";

dotenv.config({ path: '.env.local' });

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

const PORT = 3000;

// Supabase Setup
const supabaseUrl = process.env.SUPABASE_URL || "";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

// Gemini Setup
const genAI = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

app.use(cors());
app.use(express.json());

// In-memory cache for the last 5 minutes of data (fallback and monitoring)
let telemetryBuffer: TelemetryData[] = [];
const FIVE_MINUTES_MS = 5 * 60 * 1000;

async function evaluateTelemetry(data: TelemetryData[]): Promise<EvaluationResult> {
  if (!genAI) {
    console.error("Gemini API key not configured");
    return {
      stroke_probability: 0.1,
      intervention_required: false,
      ems_dispatch_report: "System uncalibrated: AI model not available.",
      is_benign_anomaly: true
    };
  }

  const prompt = `
    Analyze the following 30 seconds of preclinical telemetry data for signs of a stroke.
    A collapse is usually indicated by a sudden drop in Z-axis (tilt/gravity), erratic spikes in heart rate (>120 BPM), and rapid drops in body temperature.
    
    Data:
    ${JSON.stringify(data)}

    Return a structured JSON response identifying the probability of a stroke, if intervention is required, and a detailed EMS dispatch report summarizing the context.
  `;

  try {
    const response = await genAI.models.generateContent({
      model: "gemini-2.5-flash-preview-04-17",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            stroke_probability: { type: Type.NUMBER },
            intervention_required: { type: Type.BOOLEAN },
            ems_dispatch_report: { type: Type.STRING },
            is_benign_anomaly: { type: Type.BOOLEAN }
          },
          required: ["stroke_probability", "intervention_required", "ems_dispatch_report", "is_benign_anomaly"]
        }
      }
    });

    return JSON.parse(response.text || "{}");
  } catch (err) {
    console.error("Gemini Evaluation Failed:", err);
    return {
      stroke_probability: 0.5,
      intervention_required: true,
      ems_dispatch_report: "AI evaluation failed. Emergency state detected based on hardware triggers. Manual dispatch recommended.",
      is_benign_anomaly: false
    };
  }
}

// Ingest Endpoint
app.post("/api/ingest", async (req, res) => {
  const telemetry: TelemetryData = {
    timestamp: new Date().toISOString(),
    ...req.body
  };

  // 1. Save to Buffer
  telemetryBuffer.push(telemetry);
  const now = Date.now();
  telemetryBuffer = telemetryBuffer.filter(t => (now - new Date(t.timestamp).getTime()) < FIVE_MINUTES_MS);

  // 2. Save to Supabase (if available)
  if (supabase) {
    try {
      await supabase.from("telemetry").insert([telemetry]);
      // Optional: Cleanup old records in Supabase
      // (Usually handled by a DB cron or edge function, but we can do a quick delete)
      const fiveMinsAgo = new Date(now - FIVE_MINUTES_MS).toISOString();
      await supabase.from("telemetry").delete().lt("timestamp", fiveMinsAgo);
    } catch (err) {
      console.error("Supabase storage error:", err);
    }
  }

  // 3. Broadcast to clients
  io.emit("telemetry", telemetry);

  // 4. Trigger Logic
  const suddenCollapse = telemetry.z_axis < 2.0; // Significant tilt change
  const highHR = telemetry.heart_rate > 120;
  const tempDrop = telemetry.temperature < 35.5;

  if (suddenCollapse || highHR || tempDrop) {
    console.log("Trigger detected! Evaluating with Gemini...");
    // Fetch last 30 seconds
    const thirtySecsAgo = now - 30000;
    const window = telemetryBuffer.filter(t => new Date(t.timestamp).getTime() > thirtySecsAgo);
    
    evaluateTelemetry(window).then(result => {
      if (result.intervention_required) {
        io.emit("alert", result);
        console.warn("CRITICAL ALERT DISPATCHED:", result.ems_dispatch_report);
      } else {
        io.emit("anomaly_detected", result);
        console.log("Benign anomaly detected:", result.ems_dispatch_report);
      }
    });
  }

  res.status(200).json({ status: "ok" });
});

async function startServer() {
  // Vite Integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`GISING Server running at http://localhost:${PORT}`);
  });
}

startServer();
