import {it,expect} from 'vitest'
import {createNewGame,advanceSingleDay} from '../engine/seasonEngine'
import {manager,acceptJob,renew,currentYear,endReview,dressingRoom,talk} from '../engine/director'
import {migrateGameState} from '../state/migrations'
import {logMatch} from '../engine/individuality'
import type {MatchResult} from '../engine/types'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import {CareerDesk,ManagementReport} from '../ui/components/CareerDesk'

const base=createNewGame({userTeamId:'team_mi',seed:84,startAtLeague:true})
it('preserves achievements and spells, rejects stale offers, and renews once',()=>{
 const s=structuredClone(base)
 currentYear(s).games=15
 s.achievements=['one']
 s.sacked=true
 s.jobOffers=[{teamId:'team_csk',target:'MAKE_PLAYOFFS'}]
 const day=s.clock.day
 advanceSingleDay(s,false,true)
 expect(s.clock.day).toBe(day)
 expect(acceptJob(s,'team_rr')).toBe(false)
 expect(acceptJob(s,'team_csk')).toBe(true)
 expect(Object.values(s.teams).filter(t=>t.isUserControlled).map(t=>t.id)).toEqual(['team_csk'])
 expect(s.jobOffers).toHaveLength(0)
 expect(s.sacked).toBe(false)
 expect(s.achievements).toEqual(['one'])
 expect(currentYear(s).games).toBe(0)
 expect(manager(s).years[0].games).toBe(15)
 manager(s).expires=1
 endReview(s,1,s.userTeamId)
 expect(renew(s)).toBe(true)
 expect(renew(s)).toBe(false)
 expect(manager(s).expires).toBeGreaterThan(1)
})
it('keeps older careers playable and migrates only once',()=>{
 const s=structuredClone(base)
 s.version=7
 delete s.manager
 s.sacked=true
 migrateGameState(s)
 expect(s.version).toBe(8)
 expect(s.jobOffers?.length).toBeGreaterThan(0)
 const copy=structuredClone(s)
 expect(migrateGameState(s)).toEqual(copy)
})
it('keeps expected batting and charged runs separate, aggregates by phase and measures choices',()=>{
 const s=structuredClone(base),team=s.teams.team_mi
 const [a,b]=team.squadIds,w=s.teams.team_csk.squadIds[0]
 const row=currentYear(s)
 const ball={innings:2,over:17,batterId:a,nonStrikerId:b,bowlerId:w,runsBatter:1,runsExtras:0,expectedBat:1.2,expectedCharge:1.3,pressure:true,battingOrder:'ROTATE'}
 const m={innings2:{battingTeamId:team.id,bowlingTeamId:'team_csk'},balls:[ball,{...ball,extraType:'WIDE',runsBatter:0,runsExtras:1}]} as unknown as MatchResult
 logMatch(s,m)
 expect(s.players[a].splits?.['bat Death'].slice(0,2)).toEqual([1,1])
 expect(s.players[a].splits?.['bat pressure'][5]).toBe(2.4)
 expect(s.players[w].splits?.['bowl Death'][5]).toBe(2.6)
 expect(s.players[a].rotation).toEqual({balls:1,turned:1})
 expect(row.tactics['Bat / ROTATE'][0]).toBe(1)
 expect(renderToStaticMarkup(createElement(ManagementReport,{s}))).toContain('ROTATE')
 expect(renderToStaticMarkup(createElement(CareerDesk,{s}))).toContain('Manager career')
})
it('raises a concern after persistent benching and limits private talks',()=>{
 const s=structuredClone(base),id=s.teams.team_mi.squadIds[0],p=s.players[id]
 p.injury=null;delete p.absence;p.playingTimePromise='STARTER'
 const inn={battingTeamId:s.userTeamId}
 const res={homeTeamId:s.userTeamId,awayTeamId:'team_csk',winnerId:'team_csk',innings1:inn,innings2:inn,balls:[]} as unknown as MatchResult
 dressingRoom(s,res,new Set())
 expect(p.room?.concern).toBeFalsy()
 for(let i=0;i<3;i++)dressingRoom(s,res,new Set())
 expect(p.room?.concern).toBeTruthy()
 expect(talk(s,p)).toBe(true)
 expect(talk(s,p)).toBe(false)
})
