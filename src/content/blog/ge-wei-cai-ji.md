---
title: "隔位采集"
description: "相邻资源点不能同时选择时，如何用动态规划同时维护最大价值和最少的资源点数量。"
pubDate: "2026-11-29"
tags: ["算法","动态规划","C++"]
series: "算法题解"
featured: false
---
>一排有n个资源点，第i个资源点的价值为ai​.小月可以选择若干资源点进行采集，但不能同时选择两个相邻的资源点，也可以一个资源点都不选。 \
>请最大化被选择资源点的价值总和;如果最大总和对应多个方案，则选择资源点数量最少的方案。 \
>名词解释:两个资源点相邻，当且仅当它们的下标相差1。\
>第一行输入一个整数n $(1<=n<=2\times 10^5)$ \
>第二行输入n个整数 $a_1,a_2,…,a_n(−10^9≦a_i≦109)$。


典型的打家劫舍DP题，不过需要在此基础上进行多关键词比较。

设$dp_i$表示在第i个位置时所能得到的最大资源量,先不考虑资源点数量对$dp_i$的影响.

对于在位置$i$的决策点上，分两种情况:
    
1. $dp_i=dp_{i-1}$,即当前最大的资源量由位置${i-1}$转移而来,不过注意由于$i$和$i-1$相邻,不能加上$a_i$的值.

2. $dp_i=dp_{i-2}+a_i$,此时由于位置$i-2$与位置$i$之间的差值大于1,可以在$dp_{i-2}$的基础上加上$a_i$

两式结合取最大值,得$dp_i=max\{ dp_{i-1},dp_{i-2}+a_i\} (1<=i<=n)$.

再考虑资源点数量

## 代码
```cpp
#include <iostream>
#include <cstdio>

using namespace std;
typedef long long ll;
const  int MAX = 1e6+10;
struct ST{ll val,cnt;};
ST f[MAX];
ll a[MAX];
int n;
ST st_max(ST a,ST b)
{
    if(a.val == b.val)
        return (a.cnt<b.cnt)?(a):(b);
    return (a.val>b.val)?(a):(b);
}
int main()
{
    scanf("%d",&n);
    for(int i=1;i<=n;i++) scanf("%lld",a+i);

    f[1]=st_max({0,0},{a[1],1}); //用{0,0}解决负数的影响
    for(int i=2;i<=n;i++)
        f[i]=st_max({f[i-1].val,f[i-1].cnt},{f[i-2].val+a[i],f[i-2].cnt+1});
    printf("%lld %lld",f[n].val,f[n].cnt);
    return 0;
}
```
