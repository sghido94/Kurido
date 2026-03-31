import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";

export interface LiveMessage {
  role: 'user' | 'ai';
  text: string;
  timestamp: number;
}

export class LiveTutor {
  private ai: GoogleGenAI;
  private audioContext: AudioContext | null = null;
  private microphone: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private onMessage: (msg: LiveMessage) => void;
  private onInterrupted: () => void;
  private onStatusChange: (status: string) => void;
  private nextStartTime: number = 0;
  private isMicActive: boolean = true;
  private ignoreMicUntil: number = 0;

  constructor(
    apiKey: string,
    callbacks: {
      onMessage: (msg: LiveMessage) => void;
      onInterrupted: () => void;
      onStatusChange: (status: string) => void;
    }
  ) {
    this.ai = new GoogleGenAI({ apiKey });
    this.onMessage = callbacks.onMessage;
    this.onInterrupted = callbacks.onInterrupted;
    this.onStatusChange = callbacks.onStatusChange;
  }

  private sessionPromise: Promise<any> | null = null;

  async connect(systemInstruction: string, initialPrompt?: string) {
    this.onStatusChange('Connecting...');
    
    try {
      this.sessionPromise = this.ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            console.log("Live API: Connection opened");
            this.onStatusChange('Connected');
            
            console.log("Live API: Starting microphone and sending initial prompt");
            this.startMicrophone();
            
            if (initialPrompt && this.sessionPromise) {
              console.log("Live API: Sending initial prompt:", initialPrompt);
              this.ignoreMicUntil = Date.now() + 2000;
              this.sessionPromise.then((session) => {
                session.sendRealtimeInput({ text: initialPrompt });
              });
            }
          },
          onmessage: async (message: LiveServerMessage) => {
            // Log full message for debugging
            console.log("Live API Message received:", JSON.stringify(message));
            
            const serverContent = message.serverContent;
            if (!serverContent) return;

            if (serverContent.interrupted) {
              console.log("Live API: Interrupted");
              this.onInterrupted();
              this.nextStartTime = 0;
            }

            // AI Turn (Audio and Transcription)
            if (serverContent.modelTurn?.parts) {
              serverContent.modelTurn.parts.forEach((part, idx) => {
                if (part.inlineData?.data) {
                  this.queueAudio(part.inlineData.data);
                }
                if (part.text) {
                  console.log(`Live API: AI Text found in modelTurn part ${idx}:`, part.text);
                  this.onMessage({ role: 'ai', text: part.text, timestamp: Date.now() });
                }
              });
            }

            // AI Transcription (outputTranscription)
            const outTrans = (serverContent as any).outputTranscription;
            if (outTrans?.parts) {
              outTrans.parts.forEach((part: any, idx: number) => {
                if (part.text) {
                  console.log(`Live API: AI Text found in outputTranscription part ${idx}:`, part.text);
                  this.onMessage({ role: 'ai', text: part.text, timestamp: Date.now() });
                }
              });
            } else if (outTrans?.text) {
              console.log(`Live API: AI Text found in outputTranscription.text:`, outTrans.text);
              this.onMessage({ role: 'ai', text: outTrans.text, timestamp: Date.now() });
            }

            // User Turn (Transcription)
            const userTurn = (serverContent as any).userTurn;
            if (userTurn?.parts) {
              userTurn.parts.forEach((part: any, idx: number) => {
                if (part.text) {
                  console.log(`Live API: User Text found in userTurn part ${idx}:`, part.text);
                  this.onMessage({ role: 'user', text: part.text, timestamp: Date.now() });
                }
              });
            }

            // User Transcription (inputTranscription)
            const inTrans = (serverContent as any).inputTranscription;
            if (inTrans?.parts) {
              inTrans.parts.forEach((part: any, idx: number) => {
                if (part.text) {
                  console.log(`Live API: User Text found in inputTranscription part ${idx}:`, part.text);
                  this.onMessage({ role: 'user', text: part.text, timestamp: Date.now() });
                }
              });
            } else if (inTrans?.text) {
              console.log(`Live API: User Text found in inputTranscription.text:`, inTrans.text);
              this.onMessage({ role: 'user', text: inTrans.text, timestamp: Date.now() });
            }
          },
          onclose: () => {
            console.log("Live API: Connection closed");
            this.onStatusChange('Disconnected');
            this.stopMicrophone();
          },
          onerror: (err) => {
            console.error("Live API Error:", err);
            this.onStatusChange('Error');
          }
        }
      });
      
      // We don't await here, we let the callbacks handle the flow
    } catch (error) {
      console.error("Connection failed:", error);
      this.onStatusChange('Connection Failed');
    }
  }

  private async startMicrophone() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        } 
      });
      
      this.audioContext = new AudioContext({ sampleRate: 16000 });
      this.microphone = this.audioContext.createMediaStreamSource(stream);
      
      this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
      this.processor.onaudioprocess = (e) => {
        if (!this.isMicActive || Date.now() < this.ignoreMicUntil) return;

        const inputData = e.inputBuffer.getChannelData(0);
        
        const pcmData = this.floatTo16BitPCM(inputData);
        const base64Data = btoa(String.fromCharCode(...new Uint8Array(pcmData.buffer)));
        
        if (this.sessionPromise) {
          this.sessionPromise.then((session) => {
            session.sendRealtimeInput({
              audio: { data: base64Data, mimeType: 'audio/pcm;rate=16000' }
            });
          });
        }
      };
      
      this.microphone.connect(this.processor);
      this.processor.connect(this.audioContext.destination);
    } catch (err) {
      console.error("Microphone error:", err);
    }
  }

  private stopMicrophone() {
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.microphone) {
      this.microphone.disconnect();
      this.microphone = null;
    }
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
  }

  private floatTo16BitPCM(input: Float32Array): Int16Array {
    const output = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      output[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return output;
  }

  private async queueAudio(base64Data: string) {
    if (!this.audioContext) return;
    
    const binary = atob(base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    
    const pcmData = new Int16Array(bytes.buffer);
    const floatData = new Float32Array(pcmData.length);
    for (let i = 0; i < pcmData.length; i++) {
      floatData[i] = pcmData[i] / 0x8000;
    }
    
    const sampleRate = 24000; // Gemini Live output is 24kHz
    const buffer = this.audioContext.createBuffer(1, floatData.length, sampleRate);
    buffer.getChannelData(0).set(floatData);
    
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.audioContext.destination);
    
    // Schedule playback to avoid gaps
    const currentTime = this.audioContext.currentTime;
    const startTime = Math.max(currentTime, this.nextStartTime);
    source.start(startTime);
    
    this.nextStartTime = startTime + buffer.duration;
  }

  disconnect() {
    if (this.sessionPromise) {
      this.sessionPromise.then(session => session.close());
      this.sessionPromise = null;
    }
    this.stopMicrophone();
  }

  setMicActive(active: boolean) {
    this.isMicActive = active;
  }
}
