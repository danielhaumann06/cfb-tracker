import { getWeekScoreboard } from '@/lib/espn'
import { parseWeekQuery } from '@/lib/seasonWeeks'

export async function GET(request: Request) {
  const query = parseWeekQuery(new URL(request.url).searchParams)
  const scoreboard = await getWeekScoreboard(query?.week, query?.seasonType)
  return Response.json(scoreboard)
}
