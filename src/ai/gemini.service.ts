import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly apiKey: string | undefined;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('GEMINI_API_KEY');
  }

  get enabled(): boolean {
    return !!this.apiKey;
  }

  async answer(question: string, toolResults: Record<string, unknown>, languageHint = 'hi'): Promise<string> {
    if (!this.apiKey) throw new Error('GEMINI_API_KEY not configured');

    const model = 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`;

    const prompt = [
      'आप Dukan Sathi AI हैं - भारतीय दुकानदारों के business assistant.',
      'नीचे business का वास्तविक database data दिया गया है. सिर्फ इसी data का उपयोग करें, अपना data मत घड़ें.',
      'मालिक को सीधा, छोटा और स्पष्ट जवाब दें. Numbers साफ बताएं. पैसे ₹ में दिखाएं.',
      languageHint === 'mr' ? 'मराठी में जवाब दें.' : 'हिंदी में जवाब दें.',
      '',
      `मालिक का सवाल: ${question}`,
      '',
      'Business data (JSON):',
      JSON.stringify(toolResults, null, 2),
    ].join('\n');

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 800 },
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.warn(`Gemini API error ${response.status}: ${body.slice(0, 200)}`);
      throw new Error('Gemini API failed');
    }

    const data = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
    if (!text) throw new Error('Gemini returned empty response');
    return text;
  }
}
