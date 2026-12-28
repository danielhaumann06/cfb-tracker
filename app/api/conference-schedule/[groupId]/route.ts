import { getConferenceSchedule } from '@/lib/espn'
import { parseWeekQuery } from '@/lib/seasonWeeks'

export async function GET(
  request: Request,
  context: RouteContext<'/api/conference-schedule/[groupId]'>
) {
  const { groupId } = await context.params
  const query = parseWeekQuery(new URL(request.url).searchParams)
  const schedule = await getConferenceSchedule(
    groupId,
    query?.week,
    query?.seasonType
  )
  return Response.json(schedule)
}
