---
title: "段头法解决 01 串问题"
description: "用段头法把 01 串翻转的边界情况整理成 O(1) 的局部更新，附完整 C++ 实现。"
pubDate: "2026-11-27"
tags: ["算法","题解","C++"]
series: "算法题解"
featured: true
---
先从一道题入手[原题链接](https://www.nowcoder.com/practice/90d150ec765c4a73aab7d2b497afd99f?tpId=409&tqId=11968072&sourceUrl=%2Fexam%2Foj%2Fta%3FtpId%3D405%26type%3D409)
## 题目描述

---
给定一个长度为 n 的、仅由 a 和 b 构成的字符串。

有 q 次操作，操作分为两种：

· F i：将第 i 个字符翻转，即 a 变成 b，b 变成 a；

· A：输出三个整数：
  >1. 当前字符串中连续 a 段的个数；
  >2. 当前字符串中连续 b 段的个数；
  >3. 当前字符串中相邻字符不同的对数。

对于每个 A 操作，输出一行三个整数。

---
我们先来看看朴素的做法：


```cpp
#include <iostream>
#include <cstdio>

using namespace std;
const int MAX = 1e6+10;
int n,q,a[MAX];
char str[MAX];
int cnt[2],sum;
int main()
{
    scanf("%d %d",&n,&q);
    scanf("%s",str);
    for(int i=1;i<=n;i++)
    {
        //将ab串转化为01串
        if(str[i-1]=='a') a[i]=1;
        else a[i]=0;
    }
    if(n==1)
    {
        if(a[1]) cnt[1]=1;
        else cnt[0]=1;
        while(q--)
        {
            char opt[10];scanf("%s",opt);
            if(opt[0]=='F')
            {
                int i;scanf("%d",&i);
                int tmp=cnt[0];
                cnt[0]=cnt[1];
                cnt[1]=tmp;
            }
            else printf("%d %d 0\n",cnt[1],cnt[0]);
        }
        return 0;
    }
    if(a[n]==1) a[n+1]=0;
    else a[n+1]=1;
    int flag=a[1];
    for(int i=2;i<=n+1;i++)
    {
        if(a[i-1]!=a[i])
        {
            if(i!=n+1) sum++;
            cnt[flag]++;
            if(flag) flag=0;
            else flag=1; 
        }
    }
    while(q--)
    {
        char opt[10];scanf("%s",opt);
        if(opt[0]=='F')
        {
            int i;scanf("%d",&i);
            //f**k,怎么写成i>2了Q_Q
            if(i>1&&i<n)
            {
                if(a[i-1]==a[i+1])
                {
                    if(a[i]==a[i-1])
                    {
                        sum+=2;
                        cnt[0]++;
                        cnt[1]++;
                    }
                    else {
                        if((sum-2)>=0) sum-=2;
                        if(cnt[0]>=1) cnt[0]--;
                        if(cnt[1]>=1) cnt[1]--;
                    }
                }
            }
            else if(i==1)
            {
                if(a[1]==a[2])
                {
                    flag=(a[1])?(0):(1);
                    cnt[flag]++;
                    sum++;
                }
                else {
                    flag=(a[1])?(0):(1);
                    if(cnt[flag]>=1) cnt[flag]--;
                    if(sum>=1) sum--;
                }
            }
            else if(i==n)
            {
                if(a[n]==a[n-1])
                {
                    flag=(a[n])?(0):(1);
                    cnt[flag]++;
                    sum++;
                }
                else{
                    flag=(a[n])?(0):(1);
                    if(cnt[flag]>=1) cnt[flag]--;
                    if(sum>=1) sum--;
                }
            }
            if(a[i]==1) a[i]=0;
            else a[i]=1;
        }
        else if(opt[0]=='A')
        {
            printf("%d %d %d\n",cnt[1],cnt[0],sum);
        }
    }
    return 0;
}
```
基本思想是枚举不同组合情况，根据这些情况分别处理对a段数量，b段数量和相邻交界处不同数量的贡献。

可以看到，这种方法的问题在于对边界情况的分析很繁琐，而且一个不注意就容易写错(~~比如我的i>2~~)。

那么，有没有既能保证 *O(1)* 复杂度，又可以更方便编码的写法？

有的兄弟，这就是本篇主角--**段头法**(又称局部更新法)

## 段头法
回顾上面的做法，核心思想就一个：
对于每次翻转，我们先判断这个位置在**整个序列中的位置特征**，再根据这个特征维护cnt1,cnt0和sum.

本质上，我们是用全局视角看修改的，这也导致代码用一堆if-else判断各种情况。既然如此,我们何不转化一下视角，**只关注**这个位置i翻转后的影响?

想象一下，我们有一个由红蓝两种颜色组成的砖头墙。如果我们对第i个砖头涂色(红变蓝,蓝变红),整面墙除修改位置附近的不同颜色接轨的缝隙会会受到影响吗？**不会**,反而只有这块砖左右两边的缝隙会变化。

而段头,就是***每一段颜色的第一块砖***，并且根据上面的讨论，我们能

