import {useEffect,useRef,useState,useCallback} from 'react'
import { AppState, PixelRatio, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Canvas, type CanvasRef } from 'react-native-webgpu'
import { SafeAreaProvider,useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useKeepAwake } from 'expo-keep-awake'
import { defaults, titles, type Signature } from './src/core/config'
import { Game } from './src/runtime/game'
import { Pad } from './src/ui/Pad'

function Cadence({game,open}:{game:Game;open:()=>void}){
  const [fps,set]=useState(0)
  useEffect(()=>{const timer=setInterval(()=>set(Math.round(game.metrics.live.hz)),500);return ()=>clearInterval(timer)},[game])
  return <Pressable onPress={open} accessibilityLabel="Developer mode" hitSlop={9} style={styles.chip}>
    <View style={[styles.beacon,{backgroundColor:fps>54?'#adf8d7':fps?'#ffcd79':'#fff'}]}/>
    <Text style={styles.metric}>{fps||'–'} FPS</Text>
  </Pressable>
}
function Play(){
  useKeepAwake()
  const ref=useRef<CanvasRef>(null)
  const alive=useRef<Game|null>(null)
  const [game,setGame]=useState<Game|null>(null)
  const [spec,setWorld]=useState(defaults.salt)
  const [error,setError]=useState('')
  const [menu,setMenu]=useState<'world'|'lab'|null>(null)
  const [busy,setBusy]=useState(true)
  const insets=useSafeAreaInsets()
  const {width,height}=useWindowDimensions()
  const openLab=useCallback(()=>setMenu('lab'),[])
  const openWorld=useCallback(()=>setMenu('world'),[])
  useEffect(()=>{
    if(!game)return
    game.setMenu(menu!==null)
    if(!menu||Platform.OS!=='web')return
    const escape=(e:KeyboardEvent)=>{if(e.code==='Escape')setMenu(null)}
    window.addEventListener('keydown',escape);return ()=>window.removeEventListener('keydown',escape)
  },[game,menu])
  useEffect(()=>{
    let off:undefined|(()=>void)
    let gone=false
    const boot=async()=>{
      try{
        const ctx=ref.current?.getContext('webgpu')
        if(!ctx)throw Error('WebGPU is unavailable. Try current Safari or Chrome on HTTPS or localhost.')
        const session=alive.current=new Game(ctx)
        session.onError=setError;session.onWorld=setWorld
        session.resize(width,height,PixelRatio.get())
        await session.start(defaults.salt)
        if(gone)return
        if(__DEV__){
          const {attachProbe}=require('./src/runtime/probe') as typeof import('./src/runtime/probe')
          off=attachProbe(session)
        }
        setGame(session);setBusy(false)
      }catch(e){if(!gone){console.error(e);setError(String(e))}}
    }
    const raf=requestAnimationFrame(()=>void boot())
    const sub=AppState.addEventListener('change',state=>alive.current?.setBackground(state!=='active'))
    return ()=>{gone=true;cancelAnimationFrame(raf);off?.();sub.remove();alive.current?.dispose();alive.current=null}
  },[])
  useEffect(()=>{alive.current?.resize(width,height,PixelRatio.get())},[width,height])
  async function load(s:Signature){
    if(!game)return
    setMenu(null)
    setBusy(true)
    try{await game.load(s)}catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  return <View style={styles.all}>
    <StatusBar hidden/>
    <Canvas ref={ref} style={StyleSheet.absoluteFill} android={{backingView:'SurfaceView',opaque:true}}/>
    {game&&!menu&&!busy&&!error&&<>
      <Pad width={width} height={height} bottom={insets.bottom} game={game} onLab={openLab} onWorld={openWorld}/>
      <View pointerEvents="box-none" style={[styles.bar,{top:Math.max(insets.top+7,18)}]}>
        <Pressable onPress={openWorld} hitSlop={9} style={styles.chip} accessibilityLabel="Worlds">
          <View style={styles.sigil}/><Text style={styles.title}>{titles[spec.family]}</Text>
        </Pressable>
        <Cadence game={game} open={openLab}/>
      </View>
    </>}
    {menu&&game&&<View style={styles.veil}>
      <Pressable style={StyleSheet.absoluteFill} onPress={()=>setMenu(null)} accessibilityLabel="Close"/>
      <View style={styles.panel}>
        <Text style={styles.kicker}>{menu==='world'?'UNBOUNDED':'FIELD LAB'}</Text>
        {Object.values(defaults).map(value=><Pressable key={value.family} style={styles.row} onPress={()=>void load(value)}><Text style={styles.label}>{titles[value.family]}</Text></Pressable>)}
        <Pressable style={styles.row} onPress={()=>{game.restart();setMenu(null)}}><Text style={styles.title}>Return to start</Text></Pressable>
        <Pressable style={styles.row} onPress={()=>setMenu(null)}><Text style={styles.title}>Resume</Text></Pressable>
      </View>
    </View>}
    {(busy||error!=='')&&<View style={styles.loading}>
      <View style={styles.seal}/><Text style={styles.kicker}>UNBOUNDED</Text>
      {!!error&&<Text selectable style={styles.error}>{error}</Text>}
    </View>}
  </View>
}
export default function App(){return <SafeAreaProvider><Play/></SafeAreaProvider>}
const styles=StyleSheet.create({
 all:{flex:1,backgroundColor:'#092534'},
 bar:{position:'absolute',left:18,right:18,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
 chip:{flexDirection:'row',alignItems:'center',height:33,paddingHorizontal:13,gap:8,borderRadius:22,backgroundColor:'#09293e70',borderWidth:.8,borderColor:'#f6f7ed55'},
 beacon:{width:6,height:6,borderRadius:5},metric:{color:'#fffef2',fontSize:11,fontWeight:'600',fontVariant:['tabular-nums'],letterSpacing:.45},
 sigil:{width:13,height:13,borderWidth:1.35,borderRadius:9,borderColor:'#fff3cb'},
 title:{color:'#fffef2',fontWeight:'500',letterSpacing:.6,fontSize:13},
 veil:{...StyleSheet.absoluteFill,backgroundColor:'#06132144',alignItems:'center',justifyContent:'center'},
 panel:{width:'80%',maxWidth:360,padding:26,borderRadius:24,backgroundColor:'#0a2939ef',gap:12},
 row:{paddingVertical:12,borderBottomWidth:1,borderColor:'#eaf2df26'},
 label:{color:'#fff9e7',fontSize:26,fontFamily:Platform.OS==='ios'?'Georgia':'serif'},
 kicker:{color:'#ffeab1',fontWeight:'600',fontSize:12,letterSpacing:4},
 loading:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center',backgroundColor:'#092534',gap:24,padding:24},
 seal:{width:54,height:54,borderRadius:29,borderWidth:2,borderColor:'#ffeab1',borderBottomColor:'#e9422c'},
 error:{color:'white',fontSize:15,lineHeight:22},
})
